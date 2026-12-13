import assert from 'node:assert/strict'
import test from 'node:test'
import { TelegramError } from 'node-telegram-bot-api'
import { logFailure } from '../dist/failures.js'

test('Telegram failures expose only the category and numeric status and retry delay', t => {
  const log = t.mock.method(console, 'error', () => {})
  for (const retry of [120, 'private response']) {
    const error = new TelegramError('sensitive URL', {
      status: 429,
      body: { description: 'private description', parameters: { retry_after: retry } },
    })
    logFailure('Telegram delivery', error)
    assert.deepEqual(log.mock.calls.at(-1).arguments, [
      'Telegram delivery',
      { category: 'TelegramError', status: 429, retryAfter: retry === 120 ? 120 : undefined },
    ])
  }
})
