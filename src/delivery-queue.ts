interface DeliveryOptions<T> {
  answer: (id: string, value: T) => Promise<void>
  onError: (error: unknown) => void
  concurrency: number
}

interface Delivery<T> {
  id: string
  value: T
  expiresAt: number
  timer: ReturnType<typeof setTimeout>
}

// Even a timeout fallback needs a short window to reach a free delivery slot.
const DELIVERY_GRACE_MS = 1_000

export function createDeliveryQueue<T>({ answer, onError, concurrency }: DeliveryOptions<T>) {
  const pending = new Map<number, Delivery<T>>()
  const active = new Set<Promise<void>>()
  let closed = false

  function reportTimeout() {
    onError(new DOMException('Delivery queue timed out', 'TimeoutError'))
  }

  function cancel(userId: number) {
    const delivery = pending.get(userId)
    if (!delivery) return
    clearTimeout(delivery.timer)
    pending.delete(userId)
  }

  function startNext() {
    for (const [userId, delivery] of pending) {
      cancel(userId)
      if (performance.now() >= delivery.expiresAt) {
        reportTimeout()
        continue
      }
      start(delivery.id, delivery.value)
      return
    }
  }

  function start(id: string, value: T) {
    const task = send(id, value)
    active.add(task)
    void task.finally(() => {
      active.delete(task)
      startNext()
    })
  }

  async function send(id: string, value: T) {
    try {
      await answer(id, value)
    } catch (error) {
      onError(error)
    }
  }

  function enqueue(userId: number, id: string, value: T, queryDeadline: number) {
    if (closed) return
    const expiresAt = queryDeadline + DELIVERY_GRACE_MS
    const remaining = expiresAt - performance.now()
    if (remaining <= 0) {
      reportTimeout()
      return
    }
    if (active.size < concurrency) {
      start(id, value)
      return
    }
    pending.set(userId, {
      id,
      value,
      expiresAt,
      timer: setTimeout(() => {
        pending.delete(userId)
        reportTimeout()
      }, remaining),
    })
  }

  function close() {
    closed = true
    for (const userId of pending.keys()) cancel(userId)
  }

  return { enqueue, cancel, close, drain: () => Promise.all(active) }
}
