import assert from 'node:assert/strict'
import test from 'node:test'
import { findAvailableVideo } from '../dist/media-probe.js'

const thumbnail = 'https://pbs.twimg.com/thumbnail.jpg'
const video = 'https://video.twimg.com/video.mp4'
const alternate = 'https://v16m.tiktokcdn-us.com/video.mp4'
const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0])
const mp4 = Buffer.from('000000186674797069736f6d0000020069736f6d69736f32000000086d646174', 'hex')

function media(body, type = 'video/mp4', headers = {}) {
  return new Response(body, {
    status: headers['content-range'] ? 206 : 200,
    headers: { 'content-type': type, ...headers },
  })
}

function mockVideos(t, respond) {
  return t.mock.method(globalThis, 'fetch', async (url, options) =>
    url.href === thumbnail ? media(jpeg, 'image/jpeg') : respond(url.href, options),
  )
}

test('probes each URL once in order and stops at the first playable candidate', async t => {
  const request = mockVideos(t, url => url === alternate
    ? media(mp4, 'video/mp4; charset=binary', { 'content-range': 'bytes 0-31/10000' })
    : new Response('Forbidden', { status: 403 }))
  assert.deepEqual(await findAvailableVideo([video, video, alternate, video + '?next'], thumbnail), { video: alternate })
  assert.deepEqual(request.mock.calls.map(({ arguments: [url, options] }) =>
    [url.href, options.redirect, options.headers.Range]), [
    [thumbnail, 'manual', 'bytes=0-2'],
    [video, 'manual', 'bytes=0-31'],
    [alternate, 'manual', 'bytes=0-31'],
  ])
})

test('rejects audio, HTML, image containers, short bodies and oversized videos', async t => {
  const responses = [
    media(mp4, 'audio/mpeg'),
    media(Buffer.from('<html>file unavailable</html>'.repeat(2))),
    media(Buffer.from(mp4.toString('latin1').replace('isom', 'heic'), 'latin1')),
    media(mp4.subarray(0, 20)),
    media(mp4, 'video/mp4', { 'content-length': '20971521' }),
    media(mp4, 'video/mp4', { 'content-range': 'bytes 0-31/21471142' }),
    media(mp4, 'video/mp4', { 'content-range': 'bytes 4-35/1234' }),
  ]
  const candidates = responses.map((_, index) => video + '?id=' + index)
  const request = mockVideos(t, url => responses[candidates.indexOf(url)])
  assert.deepEqual(await findAvailableVideo(candidates, thumbnail), { issues: [
    { stage: 'video', reason: 'contentType' },
    { stage: 'video', reason: 'signature' },
    { stage: 'video', reason: 'signature' },
    { stage: 'video', reason: 'truncated', bytes: 20 },
    { stage: 'video', reason: 'tooLarge', bytes: 20971521 },
    { stage: 'video', reason: 'tooLarge', bytes: 21471142 },
    { stage: 'video', reason: 'contentRange' },
  ] })
  assert.equal(request.mock.callCount(), candidates.length + 1)
})

test('an unavailable or invalid JPEG prevents sending a video', async t => {
  const request = t.mock.method(globalThis, 'fetch', async () => media(mp4, 'image/jpeg'))
  assert.deepEqual(await findAvailableVideo([video], 'https://unrelated.example/cover'), {
    issues: [{ stage: 'thumbnail', reason: 'invalidUrl' }],
  })
  assert.deepEqual(await findAvailableVideo([video], thumbnail), {
    issues: [{ stage: 'thumbnail', reason: 'signature' }],
  })
  assert.equal(request.mock.callCount(), 1)
})

test('checks every redirect and never requests untrusted origins', async t => {
  const redirect = location => new Response(null, { status: 302, headers: { location } })
  const request = mockVideos(t, url => url === video
    ? redirect('/next')
    : redirect('https://cdninstagram.com.example/secret'))
  const candidates = [
    'http://www.tikwm.com/v',
    'https://u@www.tikwm.com/v',
    'https://www.tikwm.com:88/v',
    'https://nottwimg.com/v',
    video,
  ]
  assert.deepEqual(await findAvailableVideo(candidates, thumbnail), {
    issues: candidates.map(() => ({ stage: 'video', reason: 'invalidUrl' })),
  })
  assert.deepEqual(request.mock.calls.map(({ arguments: [url] }) => url.href),
    [thumbnail, video, 'https://video.twimg.com/next'])
})

test('reads only a split prefix and cancels the body when the server ignores Range', async t => {
  let cancelled = false
  mockVideos(t, () => media(new ReadableStream({
    start(controller) {
      controller.enqueue(mp4.subarray(0, 6))
      controller.enqueue(Buffer.concat([mp4.subarray(6), Buffer.alloc(65536)]))
    },
    cancel() {
      cancelled = true
    },
  })))
  assert.deepEqual(await findAvailableVideo([video], thumbnail), { video })
  assert.equal(cancelled, true)
})

test('an external abort reaches fetch and stops fallback', async t => {
  const controller = new AbortController()
  const request = mockVideos(t, (_, { signal }) => {
    controller.abort()
    signal.throwIfAborted()
  })
  await assert.rejects(findAvailableVideo([video, alternate], thumbnail, controller.signal), {
    name: 'AbortError',
  })
  assert.equal(request.mock.callCount(), 2)
  assert.equal(request.mock.calls[1].arguments[1].signal.aborted, true)
})

test('a per-file timeout and a network error are reported separately', async t => {
  mockVideos(t, url => {
    if (url === video) throw new DOMException('private', 'TimeoutError')
    throw new TypeError('private')
  })
  assert.deepEqual(await findAvailableVideo([video, alternate], thumbnail), { issues: [
    { stage: 'video', reason: 'timeout' },
    { stage: 'video', reason: 'network' },
  ] })
})

test('an exhausted probe budget stops further attempts', async t => {
  const budget = new AbortController()
  t.mock.method(AbortSignal, 'timeout', () => budget.signal, { times: 1 })
  const request = mockVideos(t, () => {
    budget.abort(new DOMException('private', 'TimeoutError'))
    throw budget.signal.reason
  })
  assert.deepEqual(await findAvailableVideo([video, alternate], thumbnail), { issues: [
    { stage: 'video', reason: 'timeout' },
    { stage: 'selection', reason: 'budgetExpired' },
  ] })
  assert.equal(request.mock.callCount(), 2)
})
