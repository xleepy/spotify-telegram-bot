import type TelegramBot from 'node-telegram-bot-api'
import type { AnswerInlineQueryParams } from 'node-telegram-bot-api'
import { createGameAnswer } from './handlers/doom.js'
import { resolveInstagram } from './handlers/instagram.js'
import { resolveSpotify } from './handlers/spotify.js'
import { isTikTokGallery, resolveTikTok } from './handlers/tiktok.js'
import { resolveTwitter } from './handlers/twitter.js'
import { NoVideoError } from './media.js'
import { logFailure } from './failures.js'
import { createMediaArticle } from './results.js'
import { parseSource, type Source } from './urls.js'
import { createQueryScheduler } from './query-scheduler.js'
import { normalizeInlineQuery } from './utils.js'

export type InlineAnswer = {
  results: AnswerInlineQueryParams['results']
  options?: Pick<AnswerInlineQueryParams, 'button' | 'cache_time'>
}

const sources = {
  spotify: resolveSpotify,
  twitter: resolveTwitter,
  instagram: resolveInstagram,
  tiktok: resolveTikTok,
}

function linkAnswer(source: Source, reason = 'Cannot load this post. Open the original.'): InlineAnswer {
  return {
    results: [createMediaArticle(reason, source.url.href)],
    options: { cache_time: 0 },
  }
}

export function createInlineResolver(gameUrl?: string) {
  const game = createGameAnswer(gameUrl)

  return async (query: string, signal?: AbortSignal, expiresAt?: number): Promise<InlineAnswer | undefined> => {
    const text = normalizeInlineQuery(query)
    if (text === '/doom') return game

    const source = parseSource(text)
    if (!source) return
    try {
      const resolved = await sources[source.platform](source.url, signal, expiresAt)
      const results = Array.isArray(resolved) ? resolved : [resolved]
      const linkOnly = results[0]?.type === 'article' && source.platform !== 'spotify'
      return { results, options: linkOnly ? { cache_time: 0 } : undefined }
    } catch (error) {
      signal?.throwIfAborted()
      if (error instanceof NoVideoError) return linkAnswer(source, 'This post has no video.')
      logFailure(source.platform, error)
      if (error instanceof Error && 'status' in error && error.status === 429) {
        return linkAnswer(source, 'Rate limit reached. Try again later.')
      }
      return linkAnswer(source)
    }
  }
}

export function createInlineHandler(bot: Pick<TelegramBot, 'answerInlineQuery'>, gameUrl?: string) {
  const resolve = createInlineResolver(gameUrl)
  return createQueryScheduler({
    resolve,
    requiresLoad(query) {
      const source = parseSource(query)
      if (!source) return false
      return source.platform !== 'tiktok' || !isTikTokGallery(source.url)
    },
    onTimeout(query) {
      const source = parseSource(query)
      if (source) return linkAnswer(source, 'Loading timed out. Open the original.')
    },
    async answer(id, value) {
      if (value) await bot.answerInlineQuery(id, value.results, value.options)
    },
  })
}
