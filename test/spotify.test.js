import assert from 'node:assert/strict'
import test from 'node:test'
import { resolveSpotify } from '../dist/handlers/spotify.js'
import { parseSource } from '../dist/urls.js'

const id = '4cOdK2wGLETKBW3PvgPWqT'
const track = new URL(`https://open.spotify.com/track/${id}`)
const cover = { url: 'https://i.scdn.co/image/test', width: 640, height: 640 }
const tokenUrl = 'https://accounts.spotify.com/api/token'

process.env.CLIENT_ID = 'test-client'
process.env.CLIENT_SECRET = 'test-secret'

test('Spotify canonicalizes shared URLs and keeps unsupported links out of the API', () => {
  const shared = `http://open.spotify.com/intl-de/embed/track/${id}/?si=test#abc`
  assert.equal(parseSource(shared).url.href, track.href)

  for (const url of [
    `https://open.spotify.com/artist/${id}`,
    `https://open.spotify.com/track/${id}extra`,
    `https://user@open.spotify.com/track/${id}`,
    `https://open.spotify.com:1234/track/${id}`,
    `https://open.spotify.com.invalid/track/${id}`,
  ]) {
    assert.equal(parseSource(url), null)
  }
})

test('concurrent 401s share one token refresh and retry each request once', async t => {
  let tokens = 0
  const headers = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (url === tokenUrl) return Response.json({ access_token: `token${++tokens}` })
    assert.equal(url, `https://api.spotify.com/v1/tracks/${id}`)
    const auth = options.headers.Authorization
    headers.push(auth)
    if (auth === 'Bearer token1') return new Response(null, { status: 401 })
    return Response.json({
      name: 'A & B',
      artists: [{ name: 'X' }, { name: '<Y>' }],
      album: { images: [cover] },
    })
  })

  const results = await Promise.all([resolveSpotify(track), resolveSpotify(track)])
  assert.equal(tokens, 2)
  assert.deepEqual(headers, ['Bearer token1', 'Bearer token1', 'Bearer token2', 'Bearer token2'])
  for (const result of results) {
    assert.equal(result.title, 'X, <Y>: A & B')
    assert.equal(result.thumbnail_url, cover.url)
    assert.equal(result.input_message_content.link_preview_options.url, track.href)
    assert.match(result.input_message_content.message_text, /<b>X, &lt;Y&gt;: A &amp; B<\/b>/)
  }
})
