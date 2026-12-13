import assert from 'node:assert/strict'
import test from 'node:test'
import { createInlineResolver } from '../dist/inline-query.js'

test('a Spotify Web API outage gives one non-cached link to the original track', async t => {
  process.env.CLIENT_ID = 'test-client'
  process.env.CLIENT_SECRET = 'test-secret'
  const id = '4cOdK2wGLETKBW3PvgPWqT'
  const url = `https://open.spotify.com/track/${id}`
  const tokenUrl = 'https://accounts.spotify.com/api/token'
  const log = t.mock.method(console, 'error', () => {})
  const fetch = t.mock.method(globalThis, 'fetch', async endpoint => endpoint === tokenUrl
    ? Response.json({ access_token: 'test-token' })
    : new Response(null, { status: 502 }))

  const query = createInlineResolver()
  const { results, options } = await query(url)
  assert.deepEqual(fetch.mock.calls.map(call => call.arguments[0]), [
    tokenUrl, `https://api.spotify.com/v1/tracks/${id}`,
  ])
  assert.equal(fetch.mock.calls[1].arguments[1].headers.Authorization, 'Bearer test-token')
  assert.equal(log.mock.calls[0].arguments[1].status, 502)
  assert.equal(results.length, 1)
  assert.equal(results[0].input_message_content.entities[1].url, url)
  assert.equal(options.cache_time, 0)
})
