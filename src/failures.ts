import { TelegramApiError } from 'node-telegram-bot-api'

export function retryAfterSeconds(error: unknown) {
  if (!(error instanceof Error) || !('retryAfter' in error)) return
  const { retryAfter } = error
  if (typeof retryAfter === 'number' && Number.isFinite(retryAfter)) return retryAfter
}

export function logFailure(stage: string, error: unknown) {
  let status: unknown
  if (error instanceof TelegramApiError) status = error.errorCode
  else if (error instanceof Error && 'status' in error) status = error.status

  const timeout = error instanceof Error && 'timedOut' in error && error.timedOut
  const category = error instanceof Error ? error.name : 'Unknown'
  console.error(stage, {
    category: timeout ? 'TimeoutError' : category,
    status: typeof status === 'number' ? status : undefined,
    retryAfter: retryAfterSeconds(error),
  })
}
