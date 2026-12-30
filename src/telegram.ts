import { Bot, isTransientError, ParseError } from 'node-telegram-bot-api'
import { logFailure, retryAfterSeconds } from './failures.js'
import { createInlineHandler } from './inline-query.js'

const INITIAL_RETRY_MS = 1_000
const MAX_BACKOFF_MS = 30_000

export async function runTelegramBot(token: string, gameUrl?: string) {
  // Long polling retries reads independently. Never replay an inline answer.
  const bot = new Bot(token, { maxRetries: 0, timeoutMs: 10_000 })
  const handleQuery = createInlineHandler(bot.api, gameUrl)
  let offset: number | undefined
  let backoffMs = INITIAL_RETRY_MS

  bot.catch(error => logFailure('Telegram update', error))
  bot.use((ctx, next) => {
    // A parse error ends the polling loop, which otherwise owns the offset.
    offset = ctx.update.update_id + 1
    backoffMs = INITIAL_RETRY_MS
    return next()
  })
  bot.on('inline_query', ctx => {
    const query = ctx.inlineQuery
    if (query) handleQuery(query.from.id, query.id, query.query)
  })

  const onError = (error: unknown) => logFailure('Telegram polling', error)
  while (true) {
    try {
      await bot.startPolling(undefined, { offset, onError })
      return
    } catch (error) {
      if (!isTransientError(error) && !(error instanceof ParseError)) throw error
      onError(error)
      const delayMs = Math.max(backoffMs, (retryAfterSeconds(error) ?? 0) * 1_000)
      await new Promise(resolve => setTimeout(resolve, delayMs))
      backoffMs = Math.min(backoffMs * 2, MAX_BACKOFF_MS)
    }
  }
}
