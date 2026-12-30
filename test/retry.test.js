import assert from 'node:assert/strict'
import test from 'node:test'
import { NetworkError, ParseError, TelegramApiError, TimeoutError } from 'node-telegram-bot-api'
import { classifyReadFailure } from '../dist/api/telegram.js'
import { planRetry } from '../dist/retry.js'

test('the adapter classifies SDK errors and keeps only valid retry delays', () => {
  for (const error of [new NetworkError('offline'), new TimeoutError(), new ParseError('invalid')]) {
    assert.equal(classifyReadFailure(error).kind, 'temporary')
  }
  for (const [code, kind] of [
    [401, 'fatal'], [408, 'temporary'], [409, 'conflict'], [429, 'temporary'], [503, 'temporary'],
  ]) {
    assert.equal(classifyReadFailure(new TelegramApiError(code, 'private')).kind, kind)
  }
  assert.equal(classifyReadFailure(new TypeError('unexpected')).kind, 'fatal')
  for (const value of [-1, 0.1, '10', Infinity, Number.MAX_SAFE_INTEGER]) {
    const error = new TelegramApiError(429, 'private', { retry_after: value })
    assert.deepEqual(classifyReadFailure(error), { kind: 'temporary', retryAfter: undefined })
  }
  const limited = new TelegramApiError(429, 'private', { retry_after: 45 })
  assert.deepEqual(classifyReadFailure(limited), { kind: 'temporary', retryAfter: 45 })
})

test('temporary errors double the delay up to 30 seconds and respect longer retry_after', () => {
  for (const operation of ['poll', 'startup']) {
    let previous
    for (const seconds of [1, 2, 4, 8, 16, 30, 30]) {
      previous = planRetry(operation, { kind: 'temporary' }, previous)
      assert.equal(previous.delayMs, seconds * 1_000)
    }
    const limited = planRetry(operation, { kind: 'temporary', retryAfter: 60 }, previous)
    assert.equal(limited.delayMs, 60_000)
    assert.equal(planRetry(operation, { kind: 'temporary', retryAfter: 1 }, limited).delayMs, 30_000)
    assert.equal(planRetry(operation, { kind: 'fatal' }, previous), undefined)
  }
})

test('only consecutive conflicts count against the polling limit', () => {
  const conflict = { kind: 'conflict' }
  assert.equal(planRetry('startup', conflict), undefined)
  let previous
  for (let count = 0; count < 10; count++) {
    previous = planRetry('poll', conflict, previous)
    assert.equal(previous.delayMs, 5_000)
  }
  assert.equal(planRetry('poll', conflict, previous), undefined)
  const interrupted = planRetry('poll', { kind: 'temporary' }, previous)
  const next = planRetry('poll', { kind: 'conflict', retryAfter: 7 }, interrupted)
  assert.equal(next.delayMs, 7_000)
  assert.equal(next.conflicts, 1)
  assert.equal(planRetry('poll', { kind: 'temporary' }, next).delayMs, 2_000)
})
