import assert from 'node:assert/strict'
import test from 'node:test'
import { createInlineResolver, createInlineScheduler } from '../dist/inline-query.js'

process.env.CLIENT_ID = 'test-client'
process.env.CLIENT_SECRET = 'test-secret'

const id = '4cOdK2wGLETKBW3PvgPWqT'
const trackUrl = `https://open.spotify.com/track/${id}`
const tokenUrl = 'https://accounts.spotify.com/api/token'

test('only scheduler shutdown aborts a pending Spotify token shared by different loads', async t => {
  t.mock.timers.enable()
  const shutdown = new AbortController()
  const answer = t.mock.fn()
  const schedule = createInlineScheduler(answer, undefined, shutdown.signal)
  const fetch = t.mock.method(globalThis, 'fetch', (url, { signal }) => new Promise((_, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason), { once: true })
  }))

  schedule(1, 'track', trackUrl)
  schedule(2, 'album', 'https://open.spotify.com/album/0000000000000000000000')
  t.mock.timers.tick(500)
  assert.equal(fetch.mock.callCount(), 1)
  const [url, { signal }] = fetch.mock.calls[0].arguments
  assert.equal(url, tokenUrl)
  schedule(1, 'clear', '')
  assert.equal(signal.aborted, false)
  shutdown.abort()
  assert.equal(signal.reason?.name, 'AbortError')
  await schedule.drain()
  assert.equal(fetch.mock.callCount(), 1)
  assert.equal(answer.mock.callCount(), 0)
})

test('a Spotify Web API outage gives one non-cached link to the original track', async t => {
  const log = t.mock.method(console, 'error', () => {})
  const fetch = t.mock.method(globalThis, 'fetch', async endpoint => endpoint === tokenUrl
    ? Response.json({ access_token: 'test-token' })
    : new Response(null, { status: 502 }))

  const query = createInlineResolver()
  const { results, options } = await query(trackUrl)
  assert.deepEqual(fetch.mock.calls.map(call => call.arguments[0]), [
    tokenUrl, `https://api.spotify.com/v1/tracks/${id}`,
  ])
  assert.equal(fetch.mock.calls[1].arguments[1].headers.Authorization, 'Bearer test-token')
  assert.equal(log.mock.calls[0].arguments[1].status, 502)
  assert.equal(results.length, 1)
  assert.equal(results[0].input_message_content.entities[1].url, trackUrl)
  assert.equal(options.cache_time, 0)
})
