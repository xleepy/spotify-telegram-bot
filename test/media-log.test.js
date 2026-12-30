import assert from 'node:assert/strict'
import { setImmediate } from 'node:timers/promises'
import test from 'node:test'
import ytdlp from 'yt-dlp-exec'
import { createInlineHandler } from '../dist/inline-query.js'
import { exampleVideo, mediaResponse, mockExtraction } from './media-fixtures.js'

const reel = 'https://www.instagram.com/private_user/reel/DgsQ9YioW6-/?hvrq=private_param'
const video = { ...exampleVideo, url: exampleVideo.url + '?signature=private_signed', title: 'private_title' }

async function deliver(t, { url = reel, fetch = mediaResponse, confirm = true } = {}) {
  t.mock.timers.enable()
  await setImmediate()
  const log = t.mock.method(console, 'error', () => {})
  t.mock.method(globalThis, 'fetch', fetch)
  const send = t.mock.fn(async () => confirm)
  const handler = createInlineHandler({ answerInlineQuery: send })
  handler(932716, 'private_query', url)
  t.mock.timers.tick(500)
  await setImmediate()
  await handler.drain()
  assert.equal(send.mock.callCount(), 1)
  const [payload] = send.mock.calls[0].arguments
  assert.deepEqual(Object.keys(payload).sort(), payload.results[0].type === 'article'
    ? ['cache_time', 'inline_query_id', 'results']
    : ['inline_query_id', 'results'])
  const lines = log.mock.calls.map(call => call.arguments[0]).filter(line => line.startsWith('{'))
  assert.equal(lines.length, 1)
  assert.doesNotMatch(lines[0], /private|932716|https?:|example\.jpg|twimg|signature=/)
  const entry = JSON.parse(lines[0])
  assert.equal(entry.event, 'media_answer')
  assert.ok(Number.isFinite(Date.parse(entry.time)))
  assert.equal(entry.confirmed, confirm)
  assert.equal(entry.result, payload.results[0].type === 'article' ? 'link' : payload.results[0].type)
  return entry
}

test('the confirmed link identifies a failed cover without logging the Reel URL or user', async t => {
  mockExtraction(t, video)
  const entry = await deliver(t, { fetch: () => new Response('private response', { status: 403 }) })
  assert.equal(entry.platform, 'instagram')
  assert.equal(entry.postId, 'DgsQ9YioW6-')
  assert.equal(entry.result, 'link')
  assert.deepEqual(entry.issues, [{ stage: 'thumbnail', reason: 'http', status: 403 }])
})

test('the log explains all failed MP4 candidates without leaking signed URLs', async t => {
  mockExtraction(t, { ...video, formats: [video, { ...video, url: exampleVideo.url + '?private2' }] })
  const entry = await deliver(t, { fetch: url => {
    if (url.pathname.endsWith('.jpg')) return mediaResponse(url)
    if (url.search.includes('signature')) return new Response(null, {
      status: 206, headers: { 'Content-Type': 'video/mp4', 'Content-Range': 'bytes 0-31/20971521' },
    })
    return new Response('private body', { headers: { 'Content-Type': 'text/html' } })
  } })
  assert.deepEqual(entry.issues, [
    { stage: 'video', reason: 'tooLarge', bytes: 20971521 },
    { stage: 'video', reason: 'contentType' },
  ])
})

test('a playlist with no usable videos reports its failed checks in one record', async t => {
  mockExtraction(t, { _type: 'playlist', entries: [{ formats: [] }, { ...video, thumbnail: '' }] })
  const entry = await deliver(t)
  assert.equal(entry.result, 'link')
  assert.deepEqual(entry.issues.map(issue => issue.reason), ['noCandidates', 'missingThumbnail', 'noAvailableVideos'])
})

test('a long list of failures keeps the final reason and reports the omitted count', async t => {
  mockExtraction(t, { _type: 'playlist', entries: Array(50).fill({ formats: [] }) })
  const entry = await deliver(t)
  assert.equal(entry.issues.length, 10)
  assert.equal(entry.issues.at(-1).reason, 'noAvailableVideos')
  assert.equal(entry.omitted, 41)
})

test('one playable attachment suppresses the failed probes of other entries', async t => {
  mockExtraction(t, { _type: 'playlist', entries: [{ formats: [] }, video] })
  const entry = await deliver(t)
  assert.equal(entry.result, 'video')
  assert.equal(entry.issues, undefined)
})

test('a failed TikWM cover and missing yt-dlp formats explain a TikTok link', async t => {
  mockExtraction(t, { formats: [] })
  const entry = await deliver(t, {
    url: 'https://www.tiktok.com/@private_user/video/123?private',
    fetch: url => url.pathname === '/api/'
      ? Response.json({ code: 0, data: { cover: '/private.jpg', play: '/private.mp4' } })
      : new Response(null, { status: 403 }),
  })
  assert.equal(entry.postId, '123')
  assert.deepEqual(entry.issues, [
    { stage: 'thumbnail', reason: 'http', status: 403, provider: 'tikwm' },
    { stage: 'selection', reason: 'noCandidates' },
  ])
})

test('a recovered video is logged without a false link failure or confirmation', async t => {
  mockExtraction(t, { ...video, formats: [exampleVideo] })
  const entry = await deliver(t, {
    fetch: url => url.search ? new Response(null, { status: 403 }) : mediaResponse(url),
    confirm: false,
  })
  assert.equal(entry.result, 'video')
  assert.equal(entry.issues, undefined)
})

test('HTTP errors during extraction include the code but omit short link tokens', async t => {
  t.mock.method(ytdlp, 'exec', async () => {
    throw Object.assign(new Error('private data'), { stderr: 'HTTP Error 429 private' })
  })
  const entry = await deliver(t, {
    url: 'https://www.instagram.com/share/reel/private_token/',
    fetch: () => new Response(null, { status: 302, headers: { location: '/reel/Abc/' } }),
  })
  assert.equal(entry.postId, undefined)
  assert.deepEqual(entry.issues, [{ stage: 'source', reason: 'rateLimited', status: 429 }])
})

test('an extractor HTTP failure logs the status without changing the user-facing fallback', async t => {
  t.mock.method(ytdlp, 'exec', async () => {
    throw Object.assign(new Error('private data'), { stderr: 'private HTTP Error 403: Forbidden' })
  })
  const entry = await deliver(t)
  assert.deepEqual(entry.issues, [{ stage: 'source', reason: 'failed', status: 403 }])
})

test('an unverified X attachment keeps the requested slot without the username', async t => {
  const entry = await deliver(t, {
    url: 'https://x.com/private_user/status/123/video/2?s=private',
    fetch: () => Response.json({ id_str: '123', mediaDetails: [] }),
  })
  assert.equal(entry.postId, '123/video/2')
  assert.deepEqual(entry.issues, [{ stage: 'source', reason: 'attachmentUnavailable' }])
})
