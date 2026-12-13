import assert from 'node:assert/strict'
import { setImmediate } from 'node:timers/promises'
import test from 'node:test'
import ytdlp from 'yt-dlp-exec'
import { createInlineHandler } from '../dist/inline-query.js'
import { createQueryScheduler } from '../dist/query-scheduler.js'

const url = 'https://x.com/example/status/1'

function setup(t, overrides = {}) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const loads = []
  const answers = []
  const schedule = createQueryScheduler({
    resolve: (query, signal) =>
      new Promise((resolve, reject) => loads.push({ query, signal, resolve, reject })),
    answer: async (id, value) => answers.push([id, value]),
    onTimeout: query => 'timeout ' + query,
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
    'Inline query resolution', 'Telegram delivery',
  ])
})

test('the bot cancels yt-dlp on replacement and only sends the latest deadline fallback', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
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
  const [id, [result], options] = send.mock.calls[0].arguments
  assert.equal(id, 'new')
  assert.equal(result.input_message_content.entities[1].url, next)
  assert.equal(options.cache_time, 0)
})
