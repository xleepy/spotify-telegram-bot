import assert from 'node:assert/strict'
import test from 'node:test'
import { createSpotifyResolver } from '../dist/handlers/spotify.js'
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
  const resolveSpotify = createSpotifyResolver()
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

  const answers = await Promise.all([resolveSpotify(track), resolveSpotify(track)])
  assert.equal(tokens, 2)
  assert.deepEqual(headers, ['Bearer token1', 'Bearer token1', 'Bearer token2', 'Bearer token2'])
  for (const { results: [result] } of answers) {
    assert.equal(result.title, 'X, <Y>: A & B')
    assert.equal(result.thumbnail_url, cover.url)
    assert.equal(result.input_message_content.link_preview_options.url, track.href)
    assert.match(result.input_message_content.message_text, /<b>X, &lt;Y&gt;: A &amp; B<\/b>/)
  }
})

test('Spotify rejects malformed items and never embeds unexpected markup in links', async t => {
  const resolveSpotify = createSpotifyResolver()
  const data = [
    { name: 12, artists: [], album: {} },
    { name: 'Song', artists: [{}], album: {} },
    {
      name: 'Song',
      artists: [],
      album: { images: [{ url: 'javascript:example()' }] },
      external_urls: { spotify: 'https://example.com/"bad' },
    },
  ]
  t.mock.method(globalThis, 'fetch', async url => url === tokenUrl
    ? Response.json({ access_token: 'fresh' })
    : Response.json(data.shift()))

  await assert.rejects(resolveSpotify(track), { name: 'SpotifyDataError' })
  await assert.rejects(resolveSpotify(track), { name: 'SpotifyDataError' })
  const { results: [result] } = await resolveSpotify(track)
  assert.equal(result.thumbnail_url, undefined)
  assert.equal(result.input_message_content.link_preview_options.url, track.href)
  assert.doesNotMatch(result.input_message_content.message_text, /example.com/)
})

test('Spotify reports HTTP status and retry delay without logging response data', async t => {
  const resolveSpotify = createSpotifyResolver()
  t.mock.method(globalThis, 'fetch', async url => url === tokenUrl
    ? Response.json({ access_token: 'fresh' })
    : new Response('private response', { status: 429, headers: { 'Retry-After': '60' } }))

  await assert.rejects(resolveSpotify(track), {
    name: 'SpotifyHttpError',
    message: 'Spotify returned HTTP 429',
    status: 429,
    retryAfter: 60,
  })
})

test('one cancellation does not interrupt the other request during a token refresh', async t => {
  const resolveSpotify = createSpotifyResolver()
  const controller = new AbortController()
  let tokens = 0
  let completed = 0
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (url === tokenUrl) {
      tokens++
      if (tokens === 1) return Response.json({ access_token: 'expired' })
      controller.abort()
      assert.equal(options.signal.aborted, false)
      return Response.json({ access_token: 'replacement' })
    }
    if (options.headers.Authorization !== 'Bearer replacement') {
      return new Response(null, { status: 401 })
    }
    completed++
    return Response.json({ name: 'A', artists: [], album: {} })
  })

  const first = resolveSpotify(track, controller.signal)
  const second = resolveSpotify(track)
  await assert.rejects(first, { name: 'AbortError' })
  const { results: [result] } = await second
  assert.equal(result.title, 'A')
  assert.equal(tokens, 2)
  assert.equal(completed, 1)
})

const playlist = parseSource('https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M?si=test').url

test('a public playlist uses oEmbed without authentication and ignores embedded HTML', async t => {
  const resolveSpotify = createSpotifyResolver()
  const fetch = t.mock.method(globalThis, 'fetch', async (url, options) => {
    const request = new URL(url)
    assert.equal(request.origin + request.pathname, 'https://open.spotify.com/oembed')
    assert.equal(request.searchParams.get('url'), playlist.href)
    assert.equal(options.headers, undefined)
    return Response.json({
      title: 'Hits & More',
      thumbnail_url: cover.url,
      thumbnail_width: 300,
      html: '<iframe>ignored</iframe>',
    })
  })

  const { results: [result] } = await resolveSpotify(playlist)
  assert.equal(fetch.mock.callCount(), 1)
  assert.equal(result.title, 'Hits & More')
  assert.equal(result.thumbnail_width, 300)
  assert.equal(result.input_message_content.message_text,
    `<b>Hits &amp; More</b>\n<a href="${playlist.href}">Spotify</a>`)
})

test('a missing oEmbed playlist can still use the Web API', async t => {
  const resolveSpotify = createSpotifyResolver()
  t.mock.method(globalThis, 'fetch', async url => {
    if (url === tokenUrl) return Response.json({ access_token: 'fresh' })
    if (url.startsWith('https://open.spotify.com/oembed?')) {
      return new Response(null, { status: 404 })
    }
    const request = new URL(url)
    assert.equal(request.pathname, '/v1/playlists/37i9dQZF1DXcBWIGoYBM5M')
    assert.equal(request.searchParams.get('fields'), 'name,images')
    return Response.json({ name: 'Playlist', images: [cover] })
  })

  const { results: [result] } = await resolveSpotify(playlist)
  assert.equal(result.title, 'Playlist')
  assert.equal(result.thumbnail_url, cover.url)
})

test('a rate limited oEmbed request does not trigger a second request', async t => {
  const resolveSpotify = createSpotifyResolver()
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 429 }))
  await assert.rejects(resolveSpotify(playlist), { status: 429 })
  assert.equal(fetch.mock.callCount(), 1)
})
