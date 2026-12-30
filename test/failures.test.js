import assert from 'node:assert/strict'
import test from 'node:test'
import { TelegramApiError } from 'node-telegram-bot-api'
import { logFailure } from '../dist/failures.js'

test('Telegram failures expose only the category and numeric status and retry delay', t => {
  const log = t.mock.method(console, 'error', () => {})
  for (const retry of [120, 'private response']) {
    const error = new TelegramApiError(429, 'private description', { retry_after: retry })
    logFailure('Telegram delivery', error)
    assert.deepEqual(log.mock.calls.at(-1).arguments, [
      'Telegram delivery',
      { category: 'TelegramApiError', status: 429, retryAfter: retry === 120 ? 120 : undefined },
    ])
  }
})
