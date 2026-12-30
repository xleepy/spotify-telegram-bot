import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import test from 'node:test'
import { createInlineSender, createTelegramApi } from '../dist/api/telegram.js'

for (const status of [307, 308]) {
  test(`an HTTP ${status} redirect cannot replay an inline POST`, { timeout: 5_000 }, async t => {
    const requests = []
    const server = createServer((request, response) => {
      request.resume()
      requests.push([request.method, request.url])
      if (request.url === '/') response.writeHead(status, { Location: '/forwarded' })
      response.end(JSON.stringify({ ok: true, result: true }))
    })
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    t.after(() => {
      const closed = once(server, 'close')
      server.close()
      server.closeAllConnections()
      return closed
    })

    const localFetch = globalThis.fetch
    const url = `http://127.0.0.1:${server.address().port}/`
    t.mock.method(globalThis, 'fetch', (_, options) => localFetch(url, options))
    const send = createInlineSender(createTelegramApi('123:test'))
    await assert.rejects(send('query', { results: [] }), { name: 'NetworkError' })
    assert.deepEqual(requests, [['POST', '/']])
  })
}
