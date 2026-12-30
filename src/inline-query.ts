import { createInlineSender, type InlineApi, type InlinePayload } from './api/telegram.js'
import { createGameAnswer } from './handlers/doom.js'
import { resolveInstagram } from './handlers/instagram.js'
import { createSpotifyResolver } from './handlers/spotify.js'
import { tiktok } from './handlers/tiktok.js'
import { resolveTwitter } from './handlers/twitter.js'
import { extractorStatus, NoVideoError } from './media.js'
import { logMediaAnswer, mediaContext, type LoadIssue, type MediaDiagnostics } from './media-log.js'
import { errorStatus, logFailure } from './failures.js'
import { createLinkAnswer } from './results.js'
import { parseSource, type Source } from './urls.js'
import { createQueryScheduler } from './query-scheduler.js'
import { normalizeInlineQuery } from './utils.js'

export type InlineAnswer = InlinePayload & MediaDiagnostics & {
  fallback?: LoadIssue['reason']
}

interface SourceHandler {
  localAnswer?: (url: URL) => InlineAnswer | undefined
  load: (url: URL, signal?: AbortSignal, expiresAt?: number) => Promise<InlineAnswer>
}

const fallbackTitles = {
  noVideo: 'This post has no video.',
  rateLimited: 'Rate limit reached. Try again later.',
  timeout: 'Loading timed out. Open the original.',
  notFound: 'Cannot load this post. Open the original.',
  failed: 'Cannot load this post. Open the original.',
}

function fallback(source: Source, issue: LoadIssue): InlineAnswer {
  const answer = createLinkAnswer(fallbackTitles[issue.reason], source.url.href, [issue])
  return { ...answer, fallback: issue.reason }
}

function loadFailure(source: Source, error: unknown) {
  if (error instanceof NoVideoError) return fallback(source, { stage: 'source', reason: 'noVideo' })
  logFailure(source.platform, error)
  const status = errorStatus(error)
  if (status === 429) return fallback(source, { stage: 'source', reason: 'rateLimited', status })
  if (status === 404) return fallback(source, { stage: 'source', reason: 'notFound', status })
  if (error instanceof Error && (error.name === 'TimeoutError' || ('timedOut' in error && error.timedOut))) {
    return fallback(source, { stage: 'source', reason: 'timeout' })
  }
  return fallback(source, { stage: 'source', reason: 'failed', status: status ?? extractorStatus(error) })
}

function createQueryPlanner(gameUrl?: string, shutdown?: AbortSignal) {
  const game = createGameAnswer(gameUrl)
  const sources: Record<Source['platform'], SourceHandler> = {
    spotify: { load: createSpotifyResolver(shutdown) },
    twitter: { load: resolveTwitter },
    instagram: { load: resolveInstagram },
    tiktok,
  }

  return (query: string) => {
    if (query === '/doom') return { kind: 'ready', value: game } as const
    const source = parseSource(query)
    if (!source) return { kind: 'ready', value: undefined } as const

    const handler = sources[source.platform]
    const media = mediaContext(source)
    const local = handler.localAnswer?.(source.url)
    if (local) return { kind: 'ready', value: { ...local, media } } as const

    return {
      kind: 'load',
      async resolve(signal?: AbortSignal, expiresAt?: number) {
        try {
          const answer = await handler.load(source.url, signal, expiresAt)
          return { ...answer, media }
        } catch (error) {
          signal?.throwIfAborted()
          return { ...loadFailure(source, error), media }
        }
      },
      onTimeout: () => ({ ...fallback(source, { stage: 'scheduler', reason: 'timeout' }), media }),
    } as const
  }
}

export function createInlineResolver(gameUrl?: string) {
  const prepare = createQueryPlanner(gameUrl)
  return async (query: string, signal?: AbortSignal, expiresAt?: number): Promise<InlineAnswer | undefined> => {
    const plan = prepare(normalizeInlineQuery(query))
    return plan.kind === 'ready' ? plan.value : plan.resolve(signal, expiresAt)
  }
}

export function createInlineScheduler(
  answer: (id: string, value: InlineAnswer) => Promise<void>,
  gameUrl?: string,
  signal?: AbortSignal,
) {
  return createQueryScheduler<InlineAnswer>({
    prepare: createQueryPlanner(gameUrl, signal),
    answer,
    signal,
    onDeliveryError(error) {
      if (!signal?.aborted) logFailure('Telegram delivery', error)
    },
  })
}

export function createInlineHandler(api: InlineApi, gameUrl?: string, signal?: AbortSignal) {
  const send = createInlineSender(api, signal)
  return createInlineScheduler(async (id, answer) => {
    let confirmed = false
    try {
      await send(id, answer)
      confirmed = true
    } finally {
      logMediaAnswer(answer, confirmed)
    }
  }, gameUrl, signal)
}
