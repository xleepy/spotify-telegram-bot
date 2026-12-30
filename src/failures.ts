export function retryAfterSeconds(error: unknown) {
  if (!(error instanceof Error) || !('retryAfter' in error)) return
  const { retryAfter } = error
  if (typeof retryAfter !== 'number' || !Number.isInteger(retryAfter) || retryAfter < 0) return
  if (Number.isSafeInteger(retryAfter * 1_000)) return retryAfter
}

export function errorStatus(error: unknown) {
  if (error instanceof Error && 'status' in error && typeof error.status === 'number') return error.status
}

export function logFailure(stage: string, error: unknown) {
  const apiCode = error instanceof Error && 'errorCode' in error ? error.errorCode : undefined
  const timeout = error instanceof Error && 'timedOut' in error && error.timedOut
  const category = error instanceof Error ? error.name : 'Unknown'
  console.error(stage, {
    category: timeout ? 'TimeoutError' : category,
    status: errorStatus(error) ?? (typeof apiCode === 'number' ? apiCode : undefined),
    retryAfter: retryAfterSeconds(error),
  })
}
