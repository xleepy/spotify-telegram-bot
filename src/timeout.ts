export function withTimeout(ms: number, parent?: AbortSignal | null): AbortSignal {
  const timeout = AbortSignal.timeout(ms)
  if (!parent || parent.aborted) return parent ?? timeout
  if (AbortSignal.any) return AbortSignal.any([parent, timeout])

  // Older Node 18 releases do not provide AbortSignal.any.
  const controller = new AbortController()
  for (const signal of [parent, timeout]) {
    signal.addEventListener('abort', () => controller.abort(signal.reason), {
      once: true,
      signal: controller.signal,
    })
  }
  return controller.signal
}
