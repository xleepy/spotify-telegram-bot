import assert from 'node:assert/strict'
import { setImmediate } from 'node:timers/promises'
import test from 'node:test'
import { runTelegramBot } from '../dist/telegram.js'
import { exampleVideo, mediaResponse, mockExtraction } from './media-fixtures.js'

const gameUrl = 'https://example.com/game/'
const photo = 'https://www.tiktok.com/@alice/photo/123'
const botInfo = { id: 1, is_bot: true, username: 'test_bot', first_name: 'Test' }

function ok(result) {
  return Response.json({ ok: true, result })
}

function failure(status, retryAfter) {
  return Response.json({
    ok: false, error_code: status, description: 'private response',
    parameters: { retry_after: retryAfter },
  }, { status })
}

function gatewayFailure() {
  return Response.json({ status: 503, title: 'private maintenance details' }, { status: 503 })
}

function truncatedResponse(status) {
  const body = new ReadableStream({
    start(controller) {
      controller.error(new Error('private connection details'))
    },
  })
  return new Response(body, { status })
}

function inlineUpdate(updateId, userId, queryId, query) {
  return { update_id: updateId, inline_query: { from: { id: userId }, id: queryId, query, offset: '' } }
}

function mediaRecord(call) {
  const { time, ...record } = JSON.parse(call.arguments[0])
  assert.ok(Number.isFinite(Date.parse(time)))
  return record
}

const galleryRecord = {
  event: 'media_answer', platform: 'tiktok', postId: '123', result: 'link', confirmed: true,
  issues: [{ stage: 'source', reason: 'gallery' }],
}

function pendingRequest(signal) {
  signal.throwIfAborted()
  return new Promise((_, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason), { once: true })
  })
}

async function startTestBot(t, { getMe = () => ok(botInfo), polls = [], send = () => ok(true) } = {}) {
  t.mock.timers.enable()
  await setImmediate() // Let Node 18 emit the MockTimers warning before capturing bot errors.
  const errors = t.mock.method(console, 'error', () => {})
  const methods = []
  const requests = []
  const answers = []
  const controller = new AbortController()
  t.mock.method(globalThis, 'fetch', async (target, options) => {
    const url = new URL(target)
    if (url.hostname !== 'api.telegram.org') return mediaResponse(url)
    const method = url.pathname.split('/').at(-1)
    methods.push(method)
    const form = new URLSearchParams(options.body)
    if (method === 'getMe') return getMe(options.signal)
    if (method === 'getUpdates') {
      const response = polls[requests.length]
      requests.push(form)
      return response ?? pendingRequest(options.signal)
    }
    if (method === 'answerInlineQuery') {
      answers.push(form)
      return send(options.signal)
    }
    return failure(400)
  })
  const stopped = runTelegramBot('123:test', gameUrl, controller.signal).catch(error => error)
  function stop() {
    controller.abort()
    return stopped
  }
  t.after(stop)
  await setImmediate()
  async function tick(ms) {
    t.mock.timers.tick(ms)
    await setImmediate()
  }
  return {
    methods, requests, answers, errors, stop, stopped, tick,
    get offsets() { return requests.map(form => form.get('offset')) },
  }
}

test('shutdown cancels pending startup without polling or logging an error', async t => {
  const getMe = t.mock.fn(pendingRequest)
  const bot = await startTestBot(t, { getMe })
  assert.equal(await bot.stop(), undefined)
  assert.deepEqual(bot.methods, ['getMe'])
  assert.equal(getMe.mock.calls[0].arguments[0].aborted, true)
  assert.equal(bot.errors.mock.callCount(), 0)
})

test('shutdown cancels the long poll and an in-flight answer without resending it', async t => {
  const send = t.mock.fn(pendingRequest)
  const bot = await startTestBot(t, {
    polls: [ok([inlineUpdate(10, 1, 'sending', '/doom')])],
    send,
  })
  await bot.tick(500)
  assert.equal(await bot.stop(), undefined)
  await bot.tick(10_000)
  assert.deepEqual(bot.methods, ['getMe', 'getUpdates', 'getUpdates', 'answerInlineQuery'])
  assert.equal(send.mock.calls[0].arguments[0].aborted, true)
  assert.equal(bot.errors.mock.callCount(), 0)
})

test('shutdown interrupts backoff without another poll or an abort error', async t => {
  const bot = await startTestBot(t, { polls: [failure(503)] })
  assert.equal(await bot.stop(), undefined)
  await bot.tick(1_000)
  assert.deepEqual(bot.methods, ['getMe', 'getUpdates'])
  assert.deepEqual(bot.errors.mock.calls.map(call => call.arguments[1].status), [503])
})

test('shutdown stops waiting after five seconds if a delivery ignores cancellation', async t => {
  let release
  const bot = await startTestBot(t, {
    polls: [ok([inlineUpdate(10, 1, 'stuck', '/doom')])],
    send: () => new Promise(resolve => { release = resolve }),
  })
  await bot.tick(500)
  let finished = false
  const done = bot.stop().then(() => { finished = true })
  await setImmediate()
  await bot.tick(4_999)
  assert.equal(finished, false)
  await bot.tick(1)
  assert.equal(finished, true)
  assert.deepEqual(bot.errors.mock.calls.map(call => call.arguments), [
    ['Telegram shutdown', { category: 'TimeoutError', status: undefined, retryAfter: undefined }],
  ])
  release(ok(true))
  await done
  await setImmediate()
  assert.equal(bot.answers.length, 1)
})

test('a fatal poll cancels pending queries before extraction and delivery', async t => {
  const extract = mockExtraction(t, exampleVideo)
  const bot = await startTestBot(t, { polls: [
    ok([
      inlineUpdate(1, 1, 'link', 'https://x.com/alice/status/123'),
      inlineUpdate(2, 2, 'game', '/doom'),
    ]),
    failure(401),
  ] })
  assert.equal((await bot.stopped).errorCode, 401)
  await bot.tick(500)
  assert.equal(extract.mock.callCount(), 0)
  assert.equal(bot.answers.length, 0)
})

test('startup backs off through network and server failures and honors retry_after', async t => {
  let attempts = 0
  const bot = await startTestBot(t, {
    getMe() {
      attempts++
      if (attempts === 1) throw new Error('private connection details')
      if (attempts === 2) return failure(503)
      if (attempts === 3) return failure(429, 7)
      return ok(botInfo)
    },
    polls: [ok([inlineUpdate(10, 1, 'ready', '/doom')])],
  })
  for (const [index, delay] of [1_000, 2_000, 7_000].entries()) {
    await bot.tick(delay - 1)
    assert.equal(attempts, index + 1)
    await bot.tick(1)
    assert.equal(attempts, index + 2)
  }
  await bot.tick(500)
  assert.equal(bot.answers[0].get('inline_query_id'), 'ready')
  assert.deepEqual(bot.errors.mock.calls.map(call => call.arguments), [
    ['Telegram polling', { category: 'NetworkError', status: undefined, retryAfter: undefined }],
    ['Telegram polling', { category: 'TelegramApiError', status: 503, retryAfter: undefined }],
    ['Telegram polling', { category: 'TelegramApiError', status: 429, retryAfter: 7 }],
  ])
})

test('an invalid token stops startup immediately', async t => {
  const bot = await startTestBot(t, { getMe: () => failure(401) })
  assert.equal((await bot.stopped).errorCode, 401)
  assert.deepEqual(bot.methods, ['getMe'])
  assert.deepEqual(bot.errors.mock.calls.map(call => call.arguments), [
    ['Telegram polling', { category: 'TelegramApiError', status: 401, retryAfter: undefined }],
  ])
})

test('an HTTP 401 without a Telegram response is still fatal', async t => {
  const bot = await startTestBot(t, { polls: [new Response(null, { status: 401 })] })
  assert.equal(bot.errors.mock.calls[0].arguments[1].status, 401)
  assert.equal((await bot.stopped).errorCode, 401)
  assert.deepEqual(bot.methods, ['getMe', 'getUpdates'])
})

test('a truncated HTTP 401 body cannot turn an invalid token into a retry', async t => {
  const bot = await startTestBot(t, { getMe: () => truncatedResponse(401) })
  assert.equal(bot.errors.mock.calls[0].arguments[1].status, 401)
  assert.equal((await bot.stopped).errorCode, 401)
  assert.deepEqual(bot.methods, ['getMe'])
})

test('HTTP 408 retries both startup and polling after the initial delay', async t => {
  const startup = [new Response(null, { status: 408 }), ok(botInfo)]
  const bot = await startTestBot(t, { getMe: () => startup.shift(), polls: [failure(408), ok([])] })
  await bot.tick(999)
  assert.deepEqual(bot.methods, ['getMe'])
  await bot.tick(1)
  assert.deepEqual(bot.methods, ['getMe', 'getMe', 'getUpdates'])
  await bot.tick(999)
  assert.equal(bot.requests.length, 1)
  await bot.tick(1)
  assert.equal(bot.requests.length, 3)
  assert.deepEqual(bot.errors.mock.calls.map(call => call.arguments[1].status), [408, 408])
})

test('startup retries a gateway JSON error and a missing getMe result', async t => {
  const responses = [gatewayFailure(), Response.json({ ok: true }), ok(botInfo)]
  const bot = await startTestBot(t, { getMe: () => responses.shift() })
  await bot.tick(1_000)
  await bot.tick(2_000)
  assert.deepEqual(bot.methods, ['getMe', 'getMe', 'getMe', 'getUpdates'])
  assert.equal(bot.errors.mock.callCount(), 2)
  assert.doesNotMatch(JSON.stringify(bot.errors.mock.calls), /private/)
})

test('every poll explicitly requests inline queries, including after a retry', async t => {
  const bot = await startTestBot(t, { polls: [failure(503), ok([])] })
  await bot.tick(1_000)
  assert.equal(bot.requests.length, 3)
  for (const form of bot.requests) {
    assert.deepEqual(JSON.parse(form.get('allowed_updates')), ['inline_query'])
  }
})

for (const { reason, response } of [
  { reason: 'gateway JSON with no Telegram error code', response: gatewayFailure },
  {
    reason: 'a gateway-specific error code',
    response: () => Response.json({ error_code: 1, message: 'private' }, { status: 503 }),
  },
  {
    reason: 'HTTP 503 with a contradictory Telegram error code',
    response: () => Response.json({
      ok: false, error_code: 1, description: 'private', parameters: { retry_after: 90 },
    }, { status: 503 }),
  },
  { reason: 'a null response', response: () => Response.json(null) },
  { reason: 'a truncated success response', response: () => truncatedResponse(200) },
  { reason: 'a non-boolean success flag', response: () => Response.json({ ok: 'false', result: [] }) },
  { reason: 'an empty JSON object', response: () => Response.json({}) },
  { reason: 'a missing result', response: () => Response.json({ ok: true }) },
  { reason: 'a non-array result', response: () => ok({}) },
  { reason: 'an invalid update ID', response: () => ok([{ update_id: 'invalid' }]) },
  { reason: 'a negative update ID', response: () => ok([{ update_id: -2 }]) },
  { reason: 'an update preceding the requested offset', response: () => ok([{ update_id: 49 }]) },
  { reason: 'an unsafe update ID', response: () => ok([{ update_id: Number.MAX_SAFE_INTEGER + 1 }]) },
  { reason: 'an unsafe next offset', response: () => ok([{ update_id: Number.MAX_SAFE_INTEGER }]) },
  {
    reason: 'out-of-order updates',
    response: () => ok([inlineUpdate(52, 2, 'discard', '/doom'), { update_id: 51 }]),
  },
  {
    reason: 'duplicate update IDs',
    response: () => ok([inlineUpdate(51, 2, 'discard', '/doom'), { update_id: 51 }]),
  },
]) {
  test(`polling keeps the next offset after ${reason}`, async t => {
    const bot = await startTestBot(t, { polls: [
      ok([{ update_id: 50, message: {} }]),
      response(),
      ok([inlineUpdate(51, 1, 'recovered', '/doom')]),
    ] })
    await bot.tick(999)
    assert.deepEqual(bot.offsets, [null, '51'])
    await bot.tick(1)
    await bot.tick(500)
    assert.deepEqual(bot.offsets, [null, '51', '51', '52'])
    assert.deepEqual(bot.answers.map(form => form.get('inline_query_id')), ['recovered'])
    assert.equal(bot.errors.mock.callCount(), 1)
    assert.doesNotMatch(JSON.stringify(bot.errors.mock.calls), /private/)
  })
}

test('an empty poll confirms the old offset before Telegram restarts numbering', async t => {
  const bot = await startTestBot(t, { polls: [
    ok([{ update_id: 100, message: {} }]),
    ok([]),
    ok([inlineUpdate(10, 1, 'fresh', '/doom')]),
  ] })
  await bot.tick(500)
  assert.deepEqual(bot.offsets, [null, '101', null, '11'])
  assert.deepEqual(bot.answers.map(form => form.get('inline_query_id')), ['fresh'])
  assert.equal(bot.errors.mock.callCount(), 0)
})

test('a retry after a prolonged outage cannot pin polling to an expired offset', async t => {
  let now = 0
  t.mock.method(performance, 'now', () => now)
  const bot = await startTestBot(t, { polls: [
    ok([{ update_id: 100 }]),
    failure(503),
    failure(503),
    ok([inlineUpdate(10, 1, 'fresh', '/doom')]),
  ] })
  const day = 24 * 60 * 60 * 1_000
  now = day - 1
  await bot.tick(1_000)
  assert.deepEqual(bot.offsets, [null, '101', '101'])
  now = day
  await bot.tick(2_000)
  await bot.tick(500)
  assert.deepEqual(bot.offsets, [null, '101', '101', null, '11'])
  assert.deepEqual(bot.answers.map(form => form.get('inline_query_id')), ['fresh'])
})

test('empty polls clear the delay from startup and from previous read failures', async t => {
  const startup = [failure(503), failure(503), ok(botInfo)]
  const bot = await startTestBot(t, {
    getMe: () => startup.shift(),
    polls: [ok([]), new Response('{'), ok([]), new Response('{'), ok([])],
  })
  await bot.tick(1_000)
  await bot.tick(2_000)
  assert.equal(bot.requests.length, 2)
  await bot.tick(1_000)
  assert.equal(bot.requests.length, 4)
  await bot.tick(1_000)
  assert.equal(bot.requests.length, 6)
})

test('polling waits for retry_after and ignores malformed retry delays', async t => {
  const bot = await startTestBot(t, { polls: [failure(429, 7), ok([]), failure(429, 'private')] })
  await bot.tick(6_999)
  assert.equal(bot.requests.length, 1)
  await bot.tick(1)
  assert.equal(bot.requests.length, 3)
  await bot.tick(999)
  assert.equal(bot.requests.length, 3)
  await bot.tick(1)
  assert.equal(bot.requests.length, 4)
  assert.doesNotMatch(JSON.stringify(bot.errors.mock.calls), /private/)
})

test('retry_after longer than a Node timer is honored in cancellable chunks', async t => {
  const bot = await startTestBot(t, { polls: [failure(429, 2_147_484), failure(429, 2_147_484)] })
  await bot.tick(2_147_483_647)
  assert.equal(bot.requests.length, 1)
  await bot.tick(352)
  assert.equal(bot.requests.length, 1)
  await bot.tick(1)
  assert.equal(bot.requests.length, 2)
  assert.equal(await bot.stop(), undefined)
  assert.equal(bot.errors.mock.callCount(), 2)
})

test('consecutive polling errors back off at the same offset until a batch succeeds', async t => {
  const bot = await startTestBot(t, { polls: [
    ok([inlineUpdate(40, 1, 'first', '/doom'), { update_id: 41, message: {} }]),
    failure(503),
    new Response('private invalid JSON'),
    ok([inlineUpdate(42, 2, 'next', photo)]),
  ] })
  await bot.tick(1_000)
  await bot.tick(1_999)
  assert.deepEqual(bot.offsets, [null, '42', '42'])
  await bot.tick(1)
  await bot.tick(500)
  assert.deepEqual(bot.offsets, [null, '42', '42', '42', '43'])
  assert.deepEqual(bot.answers.map(form => form.get('inline_query_id')), ['first', 'next'])
  assert.deepEqual(bot.errors.mock.calls.slice(0, 2).map(call => call.arguments), [
    ['Telegram polling', { category: 'TelegramApiError', status: 503, retryAfter: undefined }],
    ['Telegram polling', { category: 'ParseError', status: undefined, retryAfter: undefined }],
  ])
  assert.deepEqual(bot.errors.mock.calls.slice(2).map(mediaRecord), [galleryRecord])
})

for (const [body, response] of [['complete', failure], ['truncated', truncatedResponse]]) {
  test(`persistent conflicts with a ${body} body stop polling without deleting a webhook`, async t => {
    const bot = await startTestBot(t, { polls: Array.from({ length: 11 }, () => response(409)) })
    assert.equal(bot.errors.mock.calls[0].arguments[1].status, 409)
    for (let i = 0; i < 10; i++) await bot.tick(5_000)
    assert.equal((await bot.stopped).errorCode, 409)
    assert.equal(bot.offsets.length, 11)
    assert.ok(!bot.methods.includes('deleteWebhook'))
    assert.doesNotMatch(JSON.stringify(bot.errors.mock.calls), /private/)
  })
}

test('malformed inline queries neither replace valid work nor block later updates', async t => {
  const bot = await startTestBot(t, { polls: [ok([
    inlineUpdate(1, 1, 'first', '/doom'),
    inlineUpdate(2, 1, null, '/doom'),
    inlineUpdate(3, undefined, 'missing-user', '/doom'),
    inlineUpdate(4, 1, 'bad', { text: 'private' }),
    inlineUpdate(5, 2, 'last', '/doom'),
  ])] })
  await bot.tick(500)
  assert.equal(bot.errors.mock.callCount(), 3)
  for (const call of bot.errors.mock.calls) {
    assert.deepEqual(call.arguments, [
      'Telegram update', { category: 'TypeError', status: undefined, retryAfter: undefined },
    ])
  }
  assert.deepEqual(bot.answers.map(form => form.get('inline_query_id')), ['first', 'last'])
  assert.deepEqual(bot.offsets, [null, '6'])
})

test('the Telegram client delivers the latest query per user and preserves all result forms', async t => {
  mockExtraction(t, exampleVideo)
  const queryId = '98765432109876543210'
  const bot = await startTestBot(t, { polls: [ok([
    inlineUpdate(1, 1, 'old', '/doom'),
    inlineUpdate(2, 1, queryId, photo),
    inlineUpdate(3, 2, 'game', '/doom'),
    inlineUpdate(4, 3, 'video', 'https://x.com/alice/status/123'),
  ])] })
  await bot.tick(499)
  assert.equal(bot.answers.length, 0)
  await bot.tick(1)
  assert.equal(bot.answers.length, 3)
  const answers = new Map(bot.answers.map(form => [form.get('inline_query_id'), form]))
  const game = answers.get('game')
  assert.deepEqual(JSON.parse(game.get('results')), [])
  assert.equal(JSON.parse(game.get('button')).web_app.url, gameUrl)
  assert.equal(game.get('cache_time'), '0')
  const article = answers.get(queryId)
  assert.equal(article.get('cache_time'), '0')
  assert.equal(JSON.parse(article.get('results'))[0].input_message_content.entities[1].url, photo)
  const [result] = JSON.parse(answers.get('video').get('results'))
  assert.equal(result.video_url, exampleVideo.url)
  assert.equal(result.thumbnail_url, exampleVideo.thumbnail)
  assert.equal(result.caption, 'Weekend 🎬\n@alice')
  assert.deepEqual(bot.errors.mock.calls.map(mediaRecord), [
    galleryRecord,
    { event: 'media_answer', platform: 'twitter', postId: '123', result: 'video', confirmed: true },
  ])
})

for (const { reason, send, category, status, retryAfter } of [
  { reason: 'HTTP timeout', send: () => failure(408), category: 'TelegramApiError', status: 408 },
  { reason: 'truncated server error', send: () => truncatedResponse(503), category: 'TelegramApiError', status: 503 },
  { reason: 'missing delivery result', send: () => ok(undefined), category: 'ParseError' },
  { reason: 'false delivery result', send: () => ok(false), category: 'ParseError' },
  {
    reason: 'lost response',
    send: () => ({ status: 200, text: async () => { throw new Error('private') } }),
    category: 'NetworkError',
  },
  {
    reason: 'server failure',
    send: () => failure(503),
    category: 'TelegramApiError',
    status: 503,
  },
  {
    reason: 'rate limit',
    send: () => failure(429, 2),
    category: 'TelegramApiError',
    status: 429,
    retryAfter: 2,
  },
]) {
  test(`one HTTP attempt per inline answer on ${reason}`, async t => {
    const bot = await startTestBot(t, { polls: [ok([inlineUpdate(1, 1, 'send', '/doom')])], send })
    await bot.tick(500)
    await bot.tick(10_000)
    assert.equal(bot.answers.length, 1)
    assert.deepEqual(bot.errors.mock.calls.map(call => call.arguments), [
      ['Telegram delivery', { category, status, retryAfter }],
    ])
  })
}
