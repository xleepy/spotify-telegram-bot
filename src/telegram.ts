import {
  type Bot, isPollConflict, isTransientError, ParseError, TelegramApiError,
} from 'node-telegram-bot-api'
import { initializeBot, INLINE_QUERY, readUpdates } from './api/telegram.js'
import { logFailure, retryAfterSeconds } from './failures.js'
import { createInlineHandler } from './inline-query.js'

const INITIAL_RETRY_MS = 1_000
const MAX_BACKOFF_MS = 30_000
const MAX_POLL_CONFLICTS = 10
const CONFLICT_RETRY_MS = 5_000

function logPollingFailure(error: unknown) {
  logFailure('Telegram polling', error)
}

async function waitForRetry(error: unknown, delayMs: number) {
  logPollingFailure(error)
  const retryAfterMs = (retryAfterSeconds(error) ?? 0) * 1_000
  await new Promise(resolve => setTimeout(resolve, Math.max(delayMs, retryAfterMs)))
}

async function retryRead<T>(read: () => Promise<T>, maxConflicts = 0): Promise<T> {
  let conflicts = 0
  let retryDelayMs = INITIAL_RETRY_MS
  while (true) {
    try {
      return await read()
    } catch (error) {
      if (isPollConflict(error)) {
        if (conflicts >= maxConflicts) throw error
        conflicts++
        await waitForRetry(error, CONFLICT_RETRY_MS)
        continue
      }
      conflicts = 0
      const failure = error instanceof TelegramApiError && !Number.isInteger(error.errorCode)
        ? new ParseError('Missing Telegram error code')
        : error
      if (!isTransientError(failure) && !(failure instanceof ParseError)) throw failure
      await waitForRetry(failure, retryDelayMs)
      retryDelayMs = Math.min(retryDelayMs * 2, MAX_BACKOFF_MS)
    }
  }
}

function registerInlineQueries(bot: Bot, gameUrl?: string) {
  const handleQuery = createInlineHandler(bot.api, gameUrl)
  bot.catch(error => logFailure('Telegram update', error))
  bot.on(INLINE_QUERY, ctx => {
    const query = ctx.inlineQuery
    if (query) handleQuery(query.from.id, query.id, query.query)
  })
}

async function pollWithRecovery(bot: Bot) {
  let resumeOffset: number | undefined
  while (true) {
    const updates = await retryRead(() => readUpdates(bot.api, resumeOffset), MAX_POLL_CONFLICTS)
    for (const update of updates) {
      await bot.handleUpdate(update)
      resumeOffset = update.update_id + 1
    }
  }
}

export async function runTelegramBot(token: string, gameUrl?: string) {
  try {
    const bot = await retryRead(() => initializeBot(token))
    registerInlineQueries(bot, gameUrl)
    await pollWithRecovery(bot)
  } catch (error) {
    logPollingFailure(error)
    throw error
  }
}
