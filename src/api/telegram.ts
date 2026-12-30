import { type Api, Bot, ParseError } from 'node-telegram-bot-api'

export const INLINE_QUERY = 'inline_query'

function isTelegramFailure(body: string) {
  try {
    const error = JSON.parse(body)
    return error?.ok === false && Number.isInteger(error.error_code)
  } catch (error) {
    if (error instanceof SyntaxError) return false
    throw error
  }
}

// In v2.5.1 a JSON null crashes the decoder and a gateway's error_code can hide HTTP 503.
const fetchTelegram: typeof fetch = async (target, options) => {
  const response = await fetch(target, options)
  const { status } = response
  if (!response.body && status < 400) return response
  const body = await response.text()
  if (status >= 400 && !isTelegramFailure(body)) {
    const failure = { ok: false, error_code: status, description: 'HTTP error' }
    return new Response(JSON.stringify(failure), { status })
  }
  return new Response(body.trim() === 'null' ? null : body, { status })
}

export async function initializeBot(token: string) {
  // Only reads can be retried. Never replay an inline answer.
  const bot = new Bot(token, { fetch: fetchTelegram, maxRetries: 0, timeoutMs: 10_000 })
  await bot.init()
  if (!Number.isSafeInteger(bot.botInfo?.id)) throw new ParseError('Missing Telegram bot identity')
  return bot
}

export async function readUpdates(api: Pick<Api, 'getUpdates'>, offset?: number) {
  const updates = await api.getUpdates({ offset, timeout: 30, allowed_updates: [INLINE_QUERY] })
  if (!Array.isArray(updates) || updates.some(update => !Number.isSafeInteger(update?.update_id))) {
    throw new ParseError('Invalid Telegram update batch')
  }
  return updates
}
