import {
  Api, type AnswerInlineQueryParams, isPollConflict, isTransientError, ParseError, type Update,
} from 'node-telegram-bot-api'
import { logFailure, retryAfterSeconds } from '../failures.js'
import type { ReadFailure } from '../retry.js'

// SDK 2.5.1 trusts error_code even on HTTP 503 and dereferences JSON null.
const fetchTelegram: typeof fetch = async (target, options) => {
  const response = await fetch(target, options)
  const { status } = response
  const body = await response.text()
  let envelope
  try {
    envelope = JSON.parse(body)
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error
  }

  if (status >= 400) {
    const matchesStatus = envelope?.ok === false && envelope.error_code === status
    const parameters = matchesStatus ? envelope.parameters : undefined
    const failure = { ok: false, error_code: status, description: 'HTTP error', parameters }
    return new Response(JSON.stringify(failure), { status })
  }

  const code = envelope?.error_code
  const validFailure = envelope?.ok === false && Number.isInteger(code) && code >= 400 && code < 600
  // An empty body makes the SDK report ParseError for any malformed envelope.
  return new Response(envelope?.ok === true || validFailure ? body : null, { status })
}

export function classifyReadFailure(error: unknown): ReadFailure {
  if (isPollConflict(error)) return { kind: 'conflict', retryAfter: retryAfterSeconds(error) }
  if (isTransientError(error) || error instanceof ParseError) {
    return { kind: 'temporary', retryAfter: retryAfterSeconds(error) }
  }
  return { kind: 'fatal' }
}

export function createTelegramApi(token: string) {
  // Retry reads explicitly. An inline answer must never be replayed.
  return new Api(token, { fetch: fetchTelegram, maxRetries: 0, timeoutMs: 10_000 })
}

export async function verifyBot(api: Pick<Api, 'getMe'>, signal: AbortSignal) {
  const bot = await api.getMe(signal)
  if (!Number.isSafeInteger(bot?.id) || bot.id <= 0) throw new ParseError('Missing Telegram bot identity')
}

export async function readUpdates(api: Pick<Api, 'getUpdates'>, offset: number | undefined, signal: AbortSignal) {
  const updates = await api.getUpdates({ offset, timeout: 30, allowed_updates: ['inline_query'] }, signal)
  if (!Array.isArray(updates)) throw new ParseError('Invalid Telegram update batch')

  let nextOffset = offset
  for (const update of updates) {
    const id = update?.update_id
    if (!Number.isSafeInteger(id) || id < (nextOffset ?? 1) || id >= Number.MAX_SAFE_INTEGER) {
      throw new ParseError('Invalid Telegram update ID')
    }
    nextOffset = id + 1
  }

  return { queries: inlineQueries(updates), nextOffset }
}

function inlineQueries(updates: Update[]) {
  const queries = []
  for (const update of updates) {
    if (!('inline_query' in update)) continue
    const query = update.inline_query
    const userId = query?.from?.id
    if (
      !Number.isSafeInteger(userId) || userId <= 0 ||
      typeof query.id !== 'string' || !query.id || typeof query.query !== 'string'
    ) {
      logFailure('Telegram update', new TypeError('Invalid inline query'))
      continue
    }
    queries.push({ userId, id: query.id, text: query.query })
  }
  return queries
}

export type InlinePayload = {
  results: AnswerInlineQueryParams['results']
  options?: Pick<AnswerInlineQueryParams, 'button' | 'cache_time'>
}

export type InlineApi = Pick<Api, 'answerInlineQuery'>

export function createInlineSender(api: InlineApi, signal?: AbortSignal) {
  return async (id: string, { results, options }: InlinePayload) => {
    const confirmed = await api.answerInlineQuery({ inline_query_id: id, results, ...options }, signal)
    if (confirmed !== true) throw new ParseError('Unconfirmed inline answer')
  }
}
