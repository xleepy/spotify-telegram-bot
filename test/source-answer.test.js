import assert from 'node:assert/strict'
import { setImmediate } from 'node:timers/promises'
import test from 'node:test'
import ytdlp from 'yt-dlp-exec'
import { createInlineResolver, createInlineScheduler } from '../dist/inline-query.js'
import { checkSourceAnswer } from '../scripts/source-answer.js'

test('only a missing Spotify resource counts as the expected fallback link', async t => {
  process.env.CLIENT_ID = 'test-client'
  process.env.CLIENT_SECRET = 'test-secret'
  const url = 'https://open.spotify.com/track/0000000000000000000000'
  const resolve = createInlineResolver()
  t.mock.method(console, 'error', () => {})
  const statuses = [429, 502, 404]
  t.mock.method(globalThis, 'fetch', async endpoint => endpoint === 'https://accounts.spotify.com/api/token'
    ? Response.json({ access_token: 'test-token' })
    : new Response(null, { status: statuses.shift() }))
  const limited = await resolve(url)
  assert.throws(() => checkSourceAnswer(url, limited), /rate limit/)
  const unavailable = await resolve(url)
  assert.throws(() => checkSourceAnswer(url, unavailable), /missing Spotify resource/)
  const missing = await resolve(url)
  assert.equal(checkSourceAnswer(url, missing), 'link')
  assert.throws(() => checkSourceAnswer(url.replace(/0$/, '1'), missing), /Wrong fallback URL/)
})

test('a provider outage cannot confirm a missing X attachment', async t => {
  const url = 'https://x.com/alice/status/123/video/2'
  t.mock.method(console, 'error', () => {})
  t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 503 }))
  const answer = await createInlineResolver()(url)
  assert.equal(checkSourceAnswer(url, answer), 'unverified')
})

test('an extractor rate limit never counts as a missing video', async t => {
  const url = 'https://x.com/alice/status/123'
  const log = t.mock.method(console, 'error', () => {})
  t.mock.method(ytdlp, 'exec', async () => {
    throw Object.assign(new Error(), { stderr: 'private data HTTP Error 429: Too Many Requests' })
  })
  const answer = await createInlineResolver()(url)
  assert.throws(() => checkSourceAnswer(url, answer), /rate limit/)
  assert.doesNotMatch(JSON.stringify(log.mock.calls), /private data/)
})

test('a scheduler timeout cannot pass as an unavailable post', async t => {
  t.mock.timers.enable()
  t.mock.method(ytdlp, 'exec', (args, flags, { signal }) => new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason), { once: true })
  }))
  const url = 'https://x.com/alice/status/123'
  const send = t.mock.fn(async () => {})
  const schedule = createInlineScheduler(send)
  schedule(1, 'sample', url)
  t.mock.timers.tick(500)
  t.mock.timers.tick(8_000)
  await setImmediate()
  assert.equal(send.mock.callCount(), 1)
  const [, answer] = send.mock.calls[0].arguments
  assert.throws(() => checkSourceAnswer(url, answer), /timed out/)
})

test('a valid MP4 from the wrong X attachment fails without logging its URL', () => {
  const url = 'https://x.com/alice/status/123/video/2'
  const results = [{
    id: 'a', type: 'video', mime_type: 'video/mp4',
    video_url: 'https://video.twimg.com/ext_tw_video/456/file.mp4?secret=value',
    thumbnail_url: 'https://pbs.twimg.com/cover.jpg',
  }]
  assert.equal(checkSourceAnswer(url, { results }, '456'), 'video')
  assert.throws(() => checkSourceAnswer(url, { results }, '789'), { message: 'Wrong X video attachment' })
})
