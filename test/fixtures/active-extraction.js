import assert from 'node:assert/strict'
import ytdlp from 'yt-dlp-exec'

const signal = process.argv[2]
const node = ytdlp.create(process.execPath)
let extraction
let pollSignal

// Keep the wrapper's real child-process cleanup and signal handlers active.
ytdlp.exec = (_args, _flags, options) => {
  extraction = node.exec(['-e', 'setTimeout(() => {}, 2000)'], {}, options)
  extraction.once('spawn', () => process.emit(signal, signal))
  return extraction
}

globalThis.fetch = async (target, options) => {
  const method = new URL(target).pathname.split('/').at(-1)
  if (method === 'getMe') return Response.json({ ok: true, result: { id: 1 } })
  assert.equal(method, 'getUpdates')
  if (!pollSignal) {
    pollSignal = options.signal
    const inline_query = { from: { id: 1 }, id: 'query', query: 'https://x.com/alice/status/123' }
    return Response.json({ ok: true, result: [{ update_id: 1, inline_query }] })
  }
  pollSignal = options.signal
  return new Promise((_, reject) => {
    pollSignal.addEventListener('abort', () => reject(pollSignal.reason), { once: true })
  })
}

if (signal === 'SIGINT' || signal === 'SIGTERM') {
  await import('../../dist/index.js')
  assert.ok(pollSignal.aborted)
  assert.ok(extraction.killed)
}
