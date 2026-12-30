const INITIAL_RETRY_MS = 1_000
const MAX_BACKOFF_MS = 30_000
const MAX_POLL_CONFLICTS = 10
const CONFLICT_RETRY_MS = 5_000

export type ReadFailure =
  | { kind: 'temporary' | 'conflict', retryAfter?: number }
  | { kind: 'fatal' }

export type ReadOperation = 'startup' | 'poll'

interface RetryPlan {
  delayMs: number
  backoffMs: number
  conflicts: number
}

export function planRetry(operation: ReadOperation, failure: ReadFailure, previous?: RetryPlan): RetryPlan | undefined {
  if (failure.kind === 'fatal') return
  const backoffMs = previous?.backoffMs ?? INITIAL_RETRY_MS
  const retryAfterMs = (failure.retryAfter ?? 0) * 1_000
  if (failure.kind === 'conflict') {
    const conflicts = (previous?.conflicts ?? 0) + 1
    if (operation !== 'poll' || conflicts > MAX_POLL_CONFLICTS) return
    return { delayMs: Math.max(CONFLICT_RETRY_MS, retryAfterMs), backoffMs, conflicts }
  }

  return {
    delayMs: Math.max(backoffMs, retryAfterMs),
    backoffMs: Math.min(backoffMs * 2, MAX_BACKOFF_MS),
    conflicts: 0,
  }
}
