import timers from 'node:timers/promises'
import { classifyReadFailure, createTelegramApi, readUpdates, type UpdateCursor, verifyBot } from './api/telegram.js'
import { logFailure } from './failures.js'
import { createInlineHandler } from './inline-query.js'
import { planRetry, type ReadOperation } from './retry.js'

const SHUTDOWN_TIMEOUT_MS = 5_000
const MAX_TIMER_MS = 2_147_483_647

function logPollingFailure(error: unknown) {
  logFailure('Telegram polling', error)
}

async function waitForRetry(delayMs: number, signal: AbortSignal) {
  // Node turns an overflowing timeout into a 1 ms timer.
  while (delayMs > 0) {
    const chunk = Math.min(delayMs, MAX_TIMER_MS)
    await timers.setTimeout(chunk, undefined, { signal })
    delayMs -= chunk
  }
}

async function retryRead<T>(operation: ReadOperation, signal: AbortSignal, read: () => Promise<T>): Promise<T> {
  let retry
  while (true) {
    signal.throwIfAborted()
    try {
      return await read()
    } catch (error) {
      signal.throwIfAborted()
      retry = planRetry(operation, classifyReadFailure(error), retry)
      if (!retry) throw error
      logPollingFailure(error)
      await waitForRetry(retry.delayMs, signal)
    }
  }
}

async function finishPending(work: Promise<void>) {
  let timer: ReturnType<typeof setTimeout> | undefined
  const deadline = new Promise<void>(resolve => {
    timer = setTimeout(() => {
      logFailure('Telegram shutdown', new DOMException('Shutdown timed out', 'TimeoutError'))
      resolve()
    }, SHUTDOWN_TIMEOUT_MS)
  })
  try {
    await Promise.race([work, deadline])
  } finally {
    clearTimeout(timer)
  }
}

export async function runTelegramBot(token: string, gameUrl?: string, shutdown?: AbortSignal) {
  if (shutdown?.aborted) return
  const controller = new AbortController()
  const { signal } = controller
  const stop = () => controller.abort()
  const api = createTelegramApi(token)
  const schedule = createInlineHandler(api, gameUrl, signal)
  shutdown?.addEventListener('abort', stop, { once: true })

  try {
    await retryRead('startup', signal, () => verifyBot(api, signal))
    let cursor: UpdateCursor | undefined
    while (!signal.aborted) {
      const batch = await retryRead('poll', signal, () => readUpdates(api, cursor, signal))
      for (const query of batch.queries) schedule(query.userId, query.id, query.text)
      cursor = batch.nextCursor
    }
  } catch (error) {
    if (signal.aborted) return
    logPollingFailure(error)
    throw error
  } finally {
    shutdown?.removeEventListener('abort', stop)
    stop()
    await finishPending(schedule.drain())
  }
}
