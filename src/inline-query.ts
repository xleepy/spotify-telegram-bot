import { createInlineSender, type InlineApi, type InlinePayload } from './api/telegram.js'
import { createGameAnswer } from './handlers/doom.js'
import { resolveInstagram } from './handlers/instagram.js'
import { createSpotifyResolver } from './handlers/spotify.js'
import { tiktok } from './handlers/tiktok.js'
import { resolveTwitter } from './handlers/twitter.js'
import { NoVideoError } from './media.js'
import { logFailure } from './failures.js'
import { createLinkAnswer } from './results.js'
import { parseSource, type Source } from './urls.js'
import { createQueryScheduler } from './query-scheduler.js'
import { normalizeInlineQuery } from './utils.js'

export type InlineAnswer = InlinePayload & {
  fallback?: keyof typeof fallbackTitles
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

function fallback(source: Source, reason: keyof typeof fallbackTitles): InlineAnswer {
  return { ...createLinkAnswer(fallbackTitles[reason], source.url.href), fallback: reason }
}

function loadFailure(source: Source, error: unknown) {
  if (error instanceof NoVideoError) return fallback(source, 'noVideo')
  logFailure(source.platform, error)
  if (error instanceof Error && 'status' in error) {
    if (error.status === 429) return fallback(source, 'rateLimited')
    if (error.status === 404) return fallback(source, 'notFound')
  }
  if (error instanceof Error && (error.name === 'TimeoutError' || ('timedOut' in error && error.timedOut))) {
    return fallback(source, 'timeout')
  }
  return fallback(source, 'failed')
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
    const local = handler.localAnswer?.(source.url)
    if (local) return { kind: 'ready', value: local } as const

    return {
      kind: 'load',
      async resolve(signal?: AbortSignal, expiresAt?: number) {
        try {
          return await handler.load(source.url, signal, expiresAt)
        } catch (error) {
          signal?.throwIfAborted()
          return loadFailure(source, error)
        }
      },
      onTimeout: () => fallback(source, 'timeout'),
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
  return createInlineScheduler(createInlineSender(api, signal), gameUrl, signal)
}
