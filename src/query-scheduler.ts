import { createDeliveryQueue } from './delivery-queue.js'
import { logFailure } from './failures.js'
import { normalizeInlineQuery } from './utils.js'

interface LoadPlan<T> {
  kind: 'load'
  resolve: (signal: AbortSignal, expiresAt: number) => Promise<T>
  onTimeout: () => T
}

type QueryPlan<T> = { kind: 'ready', value: T | undefined } | LoadPlan<T>

interface SchedulerOptions<T> {
  prepare: (query: string) => QueryPlan<T>
  answer: (id: string, value: T) => Promise<void>
  onDeliveryError?: (error: unknown) => void
  signal?: AbortSignal
  debounceMs?: number
  timeoutMs?: number
  concurrency?: number
  deliveryConcurrency?: number
}

interface Job<T> {
  query: string
  plan: LoadPlan<T>
  subscribers: Map<number, { id: string, expiresAt: number }>
  controller: AbortController
  expiresAt: number
  timer?: ReturnType<typeof setTimeout>
  started: boolean
}

export function createQueryScheduler<T>({
  prepare,
  answer,
  onDeliveryError = error => logFailure('Query delivery', error),
  signal,
  debounceMs = 500,
  timeoutMs = 8_000,
  concurrency = 2,
  deliveryConcurrency = 4,
}: SchedulerOptions<T>) {
  const timers = new Map<number, ReturnType<typeof setTimeout>>()
  const subscriptions = new Map<number, Job<T>>()
  const jobs = new Map<string, Job<T>>()
  const running = new Set<Promise<void>>()
  const deliveries = createDeliveryQueue({
    answer,
    onError: onDeliveryError,
    concurrency: deliveryConcurrency,
  })

  function remove(job: Job<T>) {
    if (job.timer !== undefined) clearTimeout(job.timer)
    jobs.delete(job.query)
    for (const userId of job.subscribers.keys()) subscriptions.delete(userId)
  }

  function publish(job: Job<T>, value: T) {
    remove(job)
    for (const [userId, { id, expiresAt }] of job.subscribers) {
      deliveries.enqueue(userId, id, value, expiresAt)
    }
    job.subscribers.clear()
  }

  function expire(job: Job<T>) {
    job.controller.abort(new DOMException('Query timed out', 'TimeoutError'))
    publish(job, job.plan.onTimeout())
  }

  async function run(job: Job<T>) {
    job.started = true
    const loadSignal = job.controller.signal
    try {
      const value = await job.plan.resolve(loadSignal, job.expiresAt)
      if (!loadSignal.aborted) publish(job, value)
    } catch (error) {
      if (!loadSignal.aborted) {
        remove(job)
        logFailure('Inline query resolution', error)
      }
    }
  }

  function startNext() {
    if (running.size >= concurrency) return
    for (const job of jobs.values()) {
      if (job.started) continue
      if (performance.now() >= job.expiresAt) {
        expire(job)
        continue
      }
      const task = run(job)
      running.add(task)
      void task.finally(() => {
        running.delete(task)
        startNext()
      })
      return
    }
  }

  function createJob(query: string, plan: LoadPlan<T>, expiresAt: number) {
    const job: Job<T> = {
      query,
      plan,
      subscribers: new Map(),
      controller: new AbortController(),
      started: false,
      expiresAt,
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
    const expiresAt = performance.now() + timeoutMs
    let job = jobs.get(query)
    if (!job) {
      let plan
      try {
        plan = prepare(query)
      } catch (error) {
        logFailure('Inline query resolution', error)
        return
      }
      if (plan.kind === 'ready') {
        if (plan.value !== undefined) deliveries.enqueue(userId, id, plan.value, expiresAt)
        return
      }
      job = createJob(query, plan, expiresAt)
    }
    subscriptions.set(userId, job)
    job.subscribers.set(userId, { id, expiresAt })
    if (!job.started) startNext()
  }

  function schedule(userId: number, id: string, input: string) {
    if (signal?.aborted) return
    const query = normalizeInlineQuery(input)
    deliveries.cancel(userId)
    const previous = subscriptions.get(userId)
    if (previous?.query === query) {
      previous.subscribers.set(userId, { id, expiresAt: performance.now() + timeoutMs })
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

  signal?.addEventListener('abort', () => {
    for (const timer of timers.values()) clearTimeout(timer)
    timers.clear()
    deliveries.close()
    for (const job of jobs.values()) {
      remove(job)
      job.controller.abort(signal.reason)
    }
  }, { once: true })

  // After abort, only work already in progress can remain.
  async function drain() {
    await Promise.all([...running, deliveries.drain()])
  }

  return Object.assign(schedule, { drain })
}
