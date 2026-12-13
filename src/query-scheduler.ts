import { logFailure } from './failures.js'
import { normalizeInlineQuery } from './utils.js'

interface SchedulerOptions<T> {
  resolve: (query: string, signal: AbortSignal, expiresAt: number) => Promise<T>
  requiresLoad?: (query: string) => boolean
  answer: (id: string, value: T) => Promise<void>
  onTimeout: (query: string) => T
  debounceMs?: number
  timeoutMs?: number
  concurrency?: number
}

interface Job {
  query: string
  subscribers: Map<number, string>
  controller: AbortController
  expiresAt: number
  timer?: ReturnType<typeof setTimeout>
  started: boolean
}

export function createQueryScheduler<T>({
  resolve,
  requiresLoad = () => true,
  answer,
  onTimeout,
  debounceMs = 500,
  timeoutMs = 8_000,
  concurrency = 2,
}: SchedulerOptions<T>) {
  const timers = new Map<number, ReturnType<typeof setTimeout>>()
  const subscriptions = new Map<number, Job>()
  const jobs = new Map<string, Job>()
  let running = 0

  function remove(job: Job) {
    if (job.timer !== undefined) clearTimeout(job.timer)
    jobs.delete(job.query)
    for (const userId of job.subscribers.keys()) subscriptions.delete(userId)
  }

  async function send(id: string, value: T) {
    try {
      await answer(id, value)
    } catch (error) {
      logFailure('Telegram delivery', error)
    }
  }

  function publish(job: Job, value: T) {
    remove(job)
    for (const id of job.subscribers.values()) void send(id, value)
    job.subscribers.clear()
  }

  function expire(job: Job) {
    job.controller.abort(new DOMException('Query timed out', 'TimeoutError'))
    publish(job, onTimeout(job.query))
  }

  async function run(job: Job) {
    job.started = true
    const { signal } = job.controller
    try {
      const value = await resolve(job.query, signal, job.expiresAt)
      if (!signal.aborted) publish(job, value)
    } catch (error) {
      if (!signal.aborted) {
        remove(job)
        logFailure('Inline query resolution', error)
      }
    }
  }

  function startNext() {
    if (running >= concurrency) return
    for (const job of jobs.values()) {
      if (job.started) continue
      if (performance.now() >= job.expiresAt) {
        expire(job)
        continue
      }
      running++
      void run(job).finally(() => {
        running--
        startNext()
      })
      return
    }
  }

  function createJob(query: string) {
    const job: Job = {
      query,
      subscribers: new Map(),
      controller: new AbortController(),
      started: false,
      expiresAt: performance.now() + timeoutMs,
    }
    job.timer = setTimeout(() => {
      job.timer = undefined
      expire(job)
    }, timeoutMs)
    jobs.set(query, job)
    return job
  }

  function subscribe(userId: number, id: string, query: string) {
    timers.delete(userId)
    const job = jobs.get(query) ?? createJob(query)
    subscriptions.set(userId, job)
    job.subscribers.set(userId, id)
    if (job.started) return
    if (!requiresLoad(query)) {
      void run(job)
      return
    }
    startNext()
  }

  return (userId: number, id: string, input: string) => {
    const query = normalizeInlineQuery(input)
    const previous = subscriptions.get(userId)
    if (previous?.query === query) {
      previous.subscribers.set(userId, id)
      return
    }

    if (previous) {
      subscriptions.delete(userId)
      previous.subscribers.delete(userId)
      if (!previous.subscribers.size) {
        remove(previous)
        previous.controller.abort()
      }
    }

    const timer = timers.get(userId)
    if (timer !== undefined) clearTimeout(timer)
    if (!query) {
      timers.delete(userId)
      return
    }
    timers.set(userId, setTimeout(() => subscribe(userId, id, query), debounceMs))
  }
}
