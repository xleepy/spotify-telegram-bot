import assert from 'node:assert/strict'
import { setImmediate } from 'node:timers/promises'
import test from 'node:test'
import ytdlp from 'yt-dlp-exec'
import { createInlineHandler } from '../dist/inline-query.js'
import { createQueryScheduler } from '../dist/query-scheduler.js'
import { mediaResponse } from './media-fixtures.js'

const url = 'https://x.com/example/status/1'

function setup(t, overrides = {}) {
  t.mock.timers.enable()
  const loads = []
  const answers = []
  const schedule = createQueryScheduler({
    prepare: query => ({
      kind: 'load',
      resolve: signal => new Promise((resolve, reject) => loads.push({ query, signal, resolve, reject })),
      onTimeout: () => 'timeout ' + query,
    }),
    answer: async (id, value) => answers.push([id, value]),
    ...overrides,
  })
  return { schedule, loads, answers, tick: ms => t.mock.timers.tick(ms) }
}

test('debounce is per user and replacing a running query suppresses its late answer', async t => {
  const { schedule, loads, answers, tick } = setup(t)
  schedule(1, 'draft', 'first')
  schedule(2, 'other', 'second')
  tick(250)
  schedule(1, 'revised', 'third')
  tick(250)
  assert.deepEqual(loads.map(load => load.query), ['second'])
  tick(250)
  assert.equal(loads[1].query, 'third')

  schedule(1, 'final', 'fourth')
  assert.equal(loads[1].signal.aborted, true)
  tick(500)
  assert.equal(loads.length, 2)
  loads[0].resolve('other user')
  await setImmediate()
  assert.equal(loads[2].query, 'fourth')
  loads[2].resolve('latest')
  loads[1].resolve('stale')
  await setImmediate()
  assert.deepEqual(answers, [['other', 'other user'], ['final', 'latest']])
})

test('one normalized query has a single load and one answer per current subscriber', async t => {
  const { schedule, loads, answers, tick } = setup(t)
  schedule(1, 'original', '  https\\://x.com/example/status/1  ')
  schedule(2, 'other', url)
  tick(500)
  schedule(1, 'replacement', url)
  tick(500)
  assert.equal(loads.length, 1)
  assert.equal(loads[0].query, url)
  loads[0].resolve('result')
  await setImmediate()
  assert.deepEqual(answers, [['replacement', 'result'], ['other', 'result']])

  schedule(3, 'later', url)
  tick(500)
  assert.equal(loads.length, 2)
  loads[1].resolve('new result')
  await setImmediate()
  assert.deepEqual(answers.at(-1), ['later', 'new result'])
})

test('only the last departure aborts shared work, and queued cancellations never start', async t => {
  const { schedule, loads, answers, tick } = setup(t, { concurrency: 1 })
  schedule(1, 'a', url)
  schedule(2, 'b', url)
  schedule(3, 'c', 'queued')
  tick(500)
  schedule(1, 'clear-a', '')
  assert.equal(loads[0].signal.aborted, false)
  schedule(2, 'clear-b', '')
  assert.equal(loads[0].signal.aborted, true)
  schedule(3, 'clear-c', ' ')
  schedule(4, 'retry', url)
  tick(500)
  loads[0].reject(loads[0].signal.reason)
  await setImmediate()
  assert.deepEqual(loads.map(load => load.query), [url, url])
  loads[1].resolve('fresh')
  await setImmediate()
  assert.deepEqual(answers, [['retry', 'fresh']])
})

test('deadlines cover queue time and late completion cannot answer twice', async t => {
  const { schedule, loads, answers, tick } = setup(t, { concurrency: 1 })
  schedule(1, 'active', 'a')
  tick(500)
  schedule(2, 'waiting', 'b')
  tick(500)
  tick(7_500)
  assert.equal(loads[0].signal.reason.name, 'TimeoutError')
  assert.deepEqual(answers, [['active', 'timeout a']])
  tick(500)
  loads[0].resolve('late')
  await setImmediate()
  assert.equal(loads.length, 1)
  assert.deepEqual(answers, [['active', 'timeout a'], ['waiting', 'timeout b']])
})

test('a delayed timer cannot let expired work start when a slot opens', async t => {
  let now = 0
  t.mock.method(performance, 'now', () => now)
  const { schedule, loads, answers, tick } = setup(t, { concurrency: 1 })
  schedule(1, 'active', 'a')
  schedule(2, 'expired', 'b')
  tick(500)
  now = 1_000
  schedule(3, 'waiting', 'c')
  tick(500)

  now = 8_000
  schedule(1, 'clear', '')
  loads[0].reject(loads[0].signal.reason)
  await setImmediate()
  assert.deepEqual(loads.map(load => load.query), ['a', 'c'])
  loads[1].resolve('ready')
  await setImmediate()
  tick(8_000)
  assert.deepEqual(answers, [['expired', 'timeout b'], ['waiting', 'ready']])
})

test('game and photo answers keep their debounce while all network slots are busy', async t => {
  t.mock.timers.enable()
  const exec = t.mock.method(ytdlp, 'exec', (args, flags, { signal }) =>
    new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true })
    }))
  const fetch = t.mock.method(globalThis, 'fetch', async () => { throw new Error('unexpected network') })
  const send = t.mock.fn(async () => true)
  const gameUrl = 'https://example.com/game/'
  const schedule = createInlineHandler({ answerInlineQuery: send }, gameUrl)
  schedule(1, 'one', url)
  schedule(2, 'two', 'https://x.com/example/status/2')
  t.mock.timers.tick(500)
  assert.equal(exec.mock.callCount(), 2)

  const photo = 'https://www.tiktok.com/@alice/photo/123'
  schedule(3, 'game', '/doom')
  schedule(4, 'photo', photo)
  schedule(5, 'discard', '/doom')
  schedule(5, 'invalid', 'not a URL')
  t.mock.timers.tick(499)
  await setImmediate()
  assert.equal(send.mock.callCount(), 0)
  t.mock.timers.tick(1)
  await setImmediate()
  const answers = new Map(send.mock.calls.map(({ arguments: [params] }) =>
    [params.inline_query_id, params]))
  assert.equal(send.mock.callCount(), 2)
  assert.equal(answers.get('game').button.web_app.url, gameUrl)
  const { results: [result], cache_time: cacheTime } = answers.get('photo')
  assert.equal(result.title, 'TikTok photos')
  assert.equal(result.input_message_content.entities[1].url, photo)
  assert.equal(cacheTime, 0)
  assert.equal(fetch.mock.callCount(), 0)
  schedule(1, 'stop-1', '')
  schedule(2, 'stop-2', '')
  await setImmediate()
})

test('playlist probes use the time left after extraction and return ready videos before expiry', async t => {
  t.mock.timers.enable()
  let now = 0
  t.mock.method(performance, 'now', () => now)
  const entries = [1, 2, 3, 4].map(n => ({
    url: `https://video.twimg.com/${n}.mp4`, ext: 'mp4', protocol: 'https',
    thumbnail: 'https://pbs.twimg.com/cover.jpg',
  }))
  t.mock.method(ytdlp, 'exec', async () => {
    now += 7_000
    return { stdout: JSON.stringify({ _type: 'playlist', entries }) }
  })
  const budget = new AbortController()
  const timeout = t.mock.method(AbortSignal, 'timeout', () => budget.signal, { times: 1 })
  t.mock.method(globalThis, 'fetch', async target => {
    if (target.pathname === '/4.mp4') budget.abort(new DOMException('Expired', 'TimeoutError'))
    return mediaResponse(target)
  })
  const send = t.mock.fn(async () => true)
  const schedule = createInlineHandler({ answerInlineQuery: send })
  schedule(1, 'post', url)
  t.mock.timers.tick(500)
  await setImmediate()
  t.mock.timers.tick(8_000)
  const [remaining] = timeout.mock.calls[0].arguments
  assert.ok(remaining > 0 && remaining < 1_000)
  assert.equal(send.mock.callCount(), 1)
  const [{ results }] = send.mock.calls[0].arguments
  assert.deepEqual(results.map(item => item.video_url), entries.slice(0, 3).map(item => item.url))
})

test('source and delivery failures release capacity without retrying a send', async t => {
  const errors = t.mock.method(console, 'error', () => {})
  const send = t.mock.fn(async () => { throw new Error('test delivery') })
  const { schedule, loads, tick } = setup(t, { concurrency: 1, answer: send })
  schedule(1, 'a', 'one')
  schedule(2, 'b', 'two')
  tick(500)
  loads[0].reject(new Error('test source'))
  await setImmediate()
  loads[1].resolve('ready')
  await setImmediate()
  assert.equal(send.mock.callCount(), 1)
  assert.deepEqual(errors.mock.calls.map(call => call.arguments[0]), [
    'Inline query resolution', 'Query delivery',
  ])
})

test('one shared load fans out to at most four concurrent deliveries', async t => {
  const pending = []
  const sent = []
  const { schedule, loads, tick } = setup(t, {
    answer: id => new Promise(resolve => {
      sent.push(id)
      pending.push(resolve)
    }),
  })
  for (let user = 1; user <= 6; user++) schedule(user, String(user), url)
  tick(500)
  assert.equal(loads.length, 1)
  loads[0].resolve('result')
  await setImmediate()
  assert.deepEqual(sent, ['1', '2', '3', '4'])
  schedule(5, 'clear', '')
  const releaseFirst = pending.shift()
  releaseFirst()
  await setImmediate()
  assert.deepEqual(sent, ['1', '2', '3', '4', '6'])
  for (const resolve of pending) resolve()
  await schedule.drain()
})

test('a late subscriber shares the load but keeps its own delivery deadline', async t => {
  let now = 0
  t.mock.method(performance, 'now', () => now)
  let release
  const sent = []
  const { schedule, loads, tick } = setup(t, {
    deliveryConcurrency: 1,
    async answer(id) {
      sent.push(id)
      if (id === 'first') await new Promise(resolve => { release = resolve })
    },
  })
  schedule(1, 'first', url)
  tick(500)
  tick(7_400)
  schedule(2, 'late', url)
  now = 7_900
  tick(500)
  assert.equal(loads.length, 1)
  loads[0].resolve('result')
  await setImmediate()
  now = 9_100
  tick(1_200)
  release()
  await setImmediate()
  assert.deepEqual(sent, ['first', 'late'])
})

test('a preparation error is isolated to its query and logged safely', async t => {
  const errors = t.mock.method(console, 'error', () => {})
  const { schedule, tick, answers } = setup(t, {
    prepare(query) {
      if (query === 'bad') throw new TypeError('private query')
      return { kind: 'ready', value: query }
    },
  })
  schedule(1, 'first', 'bad')
  schedule(2, 'second', 'good')
  tick(500)
  assert.deepEqual(answers, [['second', 'good']])
  assert.deepEqual(errors.mock.calls.map(call => call.arguments), [
    ['Inline query resolution', { category: 'TypeError', status: undefined, retryAfter: undefined }],
  ])
})

test('stale deliveries expire while a timeout answer gets its own chance to send', async t => {
  let release
  let now = 0
  t.mock.method(performance, 'now', () => now)
  const onDeliveryError = t.mock.fn()
  const sent = []
  const { schedule, loads, tick } = setup(t, {
    deliveryConcurrency: 1,
    onDeliveryError,
    async answer(id, value) {
      sent.push([id, value])
      if (id === 'busy') await new Promise(resolve => { release = resolve })
    },
  })
  schedule(1, 'busy', 'a')
  schedule(2, 'stale', 'a')
  tick(500)
  loads[0].resolve('ready')
  await setImmediate()
  tick(500)
  schedule(3, 'fallback', 'b')
  now = 1_000
  tick(500)
  now = 9_000
  tick(8_000)
  release()
  loads[1].resolve('late')
  await setImmediate()
  assert.deepEqual(sent, [['busy', 'ready'], ['fallback', 'timeout b']])
  assert.equal(onDeliveryError.mock.callCount(), 1)
  assert.equal(onDeliveryError.mock.calls[0].arguments[0].name, 'TimeoutError')
})

test('shutdown cancels queued work and waits for active loads and deliveries', async t => {
  const controller = new AbortController()
  const sent = []
  let release
  const { schedule, loads, tick } = setup(t, {
    signal: controller.signal,
    concurrency: 1,
    deliveryConcurrency: 1,
    answer: id => new Promise(resolve => {
      sent.push(id)
      release = resolve
    }),
  })
  schedule(1, 'sending', 'a')
  schedule(2, 'queued send', 'a')
  schedule(3, 'loading', 'b')
  schedule(4, 'queued load', 'c')
  tick(500)
  loads[0].resolve('ready')
  await setImmediate()
  schedule(5, 'debounced', 'd')
  controller.abort()
  assert.ok(loads[1].signal.aborted)
  schedule(6, 'stopped', 'e')
  let drained = false
  const done = schedule.drain().then(() => { drained = true })
  tick(10_000)
  await setImmediate()
  assert.equal(drained, false)
  loads[1].resolve('late')
  await setImmediate()
  assert.equal(drained, false)
  release()
  await done
  assert.deepEqual(loads.map(load => load.query), ['a', 'b'])
  assert.deepEqual(sent, ['sending'])
})

test('the bot cancels yt-dlp on replacement and only sends the latest deadline fallback', async t => {
  t.mock.timers.enable()
  const log = t.mock.method(console, 'error', () => {})
  const signals = []
  t.mock.method(ytdlp, 'exec', async (args, flags, options) => {
    const { signal } = options
    signals.push(signal)
    return new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true })
    })
  })
  const send = t.mock.fn(async () => true)
  const schedule = createInlineHandler({ answerInlineQuery: send })
  schedule(1, 'old', url)
  t.mock.timers.tick(500)
  const next = 'https://x.com/example/status/2'
  schedule(1, 'new', next)
  assert.ok(signals[0].aborted)
  t.mock.timers.tick(500)
  t.mock.timers.tick(8_000)
  await setImmediate()
  assert.equal(signals[1].reason.name, 'TimeoutError')
  assert.equal(send.mock.callCount(), 1)
  const [{ inline_query_id: id, results: [result], cache_time: cacheTime }] = send.mock.calls[0].arguments
  assert.equal(id, 'new')
  assert.equal(result.input_message_content.entities[1].url, next)
  assert.equal(cacheTime, 0)
  assert.equal(log.mock.callCount(), 1)
  const entry = JSON.parse(log.mock.calls[0].arguments[0])
  assert.equal(entry.postId, '2')
  assert.deepEqual(entry.issues, [{ stage: 'scheduler', reason: 'timeout' }])
})
