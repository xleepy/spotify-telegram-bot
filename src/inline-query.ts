import type { AnswerInlineQueryParams } from 'node-telegram-bot-api'
import { createGameAnswer } from './handlers/doom.js'
import { resolveInstagram } from './handlers/instagram.js'
import { resolveSpotify } from './handlers/spotify.js'
import { resolveTikTok } from './handlers/tiktok.js'
import { resolveTwitter } from './handlers/twitter.js'
import { parseSource } from './urls.js'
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

export function createInlineResolver(gameUrl?: string) {
  const game = createGameAnswer(gameUrl)

  return async (query: string): Promise<InlineAnswer | undefined> => {
    const text = normalizeInlineQuery(query)
    if (text === '/doom') return game

    const source = parseSource(text)
    if (!source) return
    const result = await sources[source.platform](source.url)
    return { results: [result] }
  }
}
