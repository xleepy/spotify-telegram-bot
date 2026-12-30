import { TelegramApiError } from 'node-telegram-bot-api'

export function logFailure(stage: string, error: unknown) {
  const telegram = error instanceof TelegramApiError ? error : undefined
  const status = telegram
    ? telegram.errorCode
    : error instanceof Error && 'status' in error ? error.status : undefined
  const retryAfter = telegram
    ? telegram.retryAfter
    : error instanceof Error && 'retryAfter' in error ? error.retryAfter : undefined
  const timeout = error instanceof Error && 'timedOut' in error && error.timedOut
  const category = error instanceof Error ? error.name : 'Unknown'
  console.error(stage, {
    category: timeout ? 'TimeoutError' : category,
    status: typeof status === 'number' ? status : undefined,
    retryAfter: typeof retryAfter === 'number' ? retryAfter : undefined,
  })
}
