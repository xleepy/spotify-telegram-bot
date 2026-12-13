import { TelegramError } from 'node-telegram-bot-api'

function telegramRetryAfter(body: unknown) {
  if (!body || typeof body !== 'object' || !('parameters' in body)) return
  const { parameters } = body
  if (!parameters || typeof parameters !== 'object' || !('retry_after' in parameters)) return
  return parameters.retry_after
}

export function logFailure(stage: string, error: unknown) {
  const response = error instanceof TelegramError ? error.response : undefined
  const status = error instanceof Error && 'status' in error ? error.status : response?.status
  const retryAfter = error instanceof Error && 'retryAfter' in error
    ? error.retryAfter
    : telegramRetryAfter(response?.body)
  const timeout = error instanceof Error && 'timedOut' in error && error.timedOut
  const category = error instanceof Error ? error.name : 'Unknown'
  console.error(stage, {
    category: timeout ? 'TimeoutError' : category,
    status: typeof status === 'number' ? status : undefined,
    retryAfter: typeof retryAfter === 'number' ? retryAfter : undefined,
  })
}
