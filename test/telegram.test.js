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

function inlineUpdate(updateId, userId, queryId, query) {
  return { update_id: updateId, inline_query: { from: { id: userId }, id: queryId, query, offset: '' } }
}

async function startTestBot(t, { getMe = () => ok(botInfo), polls = [], send = () => ok(true) } = {}) {
  t.mock.timers.enable()
  await setImmediate() // Let Node 18 emit the MockTimers warning before capturing bot errors.
  const errors = t.mock.method(console, 'error', () => {})
  const methods = []
  const requests = []
  const answers = []
  let endPoll
  t.mock.method(globalThis, 'fetch', async (target, options) => {
    const url = new URL(target)
    if (url.hostname !== 'api.telegram.org') return mediaResponse(url)
    const method = url.pathname.split('/').at(-1)
    methods.push(method)
    const form = new URLSearchParams(options.body)
    if (method === 'getMe') return getMe()
    if (method === 'getUpdates') {
      const response = polls[requests.length]
      requests.push(form)
      if (response) return response
      return new Promise(resolve => { endPoll = resolve })
    }
    if (method === 'answerInlineQuery') {
      answers.push(form)
      return send()
    }
    return failure(400)
  })
  const stopped = runTelegramBot('123:test', gameUrl).catch(error => error)
  t.after(async () => {
    if (!endPoll) return
    endPoll(failure(401))
    assert.equal((await stopped).errorCode, 401)
  })
  await setImmediate()
  async function tick(ms) {
    t.mock.timers.tick(ms)
    await setImmediate()
  }
  return {
    methods, requests, answers, errors, stopped, tick,
    get offsets() { return requests.map(form => form.get('offset')) },
  }
}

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
  { reason: 'a null response', response: () => Response.json(null) },
  { reason: 'an empty JSON object', response: () => Response.json({}) },
  { reason: 'a missing result', response: () => Response.json({ ok: true }) },
  { reason: 'a non-array result', response: () => ok({}) },
  { reason: 'an invalid update ID', response: () => ok([{ update_id: 'invalid' }]) },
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
  assert.deepEqual(bot.errors.mock.calls.map(call => call.arguments), [
    ['Telegram polling', { category: 'TelegramApiError', status: 503, retryAfter: undefined }],
    ['Telegram polling', { category: 'ParseError', status: undefined, retryAfter: undefined }],
  ])
})

test('persistent polling conflicts stop without deleting a webhook', async t => {
  const bot = await startTestBot(t, { polls: Array.from({ length: 11 }, () => failure(409)) })
  for (let i = 0; i < 10; i++) await bot.tick(5_000)
  assert.equal((await bot.stopped).errorCode, 409)
  assert.equal(bot.offsets.length, 11)
  assert.ok(!bot.methods.includes('deleteWebhook'))
})

test('a malformed update is logged safely and does not discard the rest of the batch', async t => {
  const bot = await startTestBot(t, { polls: [ok([
    inlineUpdate(1, 1, 'bad', { text: 'private' }),
    inlineUpdate(2, 2, 'good', '/doom'),
  ])] })
  await bot.tick(500)
  assert.deepEqual(bot.errors.mock.calls.map(call => call.arguments), [
    ['Telegram update', { category: 'TypeError', status: undefined, retryAfter: undefined }],
  ])
  assert.deepEqual(bot.answers.map(form => form.get('inline_query_id')), ['good'])
  assert.deepEqual(bot.offsets, [null, '3'])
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
  assert.equal(bot.errors.mock.callCount(), 0)
})

for (const { reason, send, category, status, retryAfter } of [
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
