import assert from 'node:assert/strict'
import test from 'node:test'
import ytdlp from 'yt-dlp-exec'
import { handler as twitter } from '../dist/handlers/twitter.js'
import { handler as instagram } from '../dist/handlers/instagram.js'
import { handler as tiktok } from '../dist/handlers/tiktok.js'
import { createHandler as createGame } from '../dist/handlers/doom.js'
import { createHandler as createSpotify } from '../dist/handlers/spotify.js'
import spotifyInit from '../dist/api/spotify.js'
import { normalizeInlineQuery } from '../dist/utils.js'

const handlers = [
  createSpotify(await spotifyInit()), twitter, instagram, tiktok, createGame('https://example.com/game/'),
]

async function query(input) {
  const text = normalizeInlineQuery(input)
  const handler = handlers.find(h => h.matches(text))
  if (!handler) return

  const answers = []
  await handler.handle(text, 'query', {
    async answerInlineQuery(id, results, options) {
      assert.equal(id, 'query')
      answers.push({ results, options })
    },
  })
  assert.equal(answers.length, 1)
  return answers[0]
}

const video = {
  title: 'Weekend 🎬',
  url: 'https://video.twimg.com/example.mp4',
  protocol: 'https',
  ext: 'mp4',
  acodec: 'aac',
  thumbnail: 'https://pbs.twimg.com/example.jpg',
}

function extract(t, info) {
  return t.mock.method(ytdlp, 'exec', async () => ({ stdout: JSON.stringify(info) }))
}

test('escaped X links retain query parameters, video and UTF-16 caption offsets', async t => {
  const exec = extract(t, video)
  const { results: [result] } = await query('  https\\://x\\.com/alice/status/123?a=1#fragment  ')
  const url = 'https://x.com/alice/status/123?a=1'
  assert.equal(exec.mock.calls[0].arguments[0].at(-1), url)
  assert.equal(result.type, 'video')
  assert.equal(result.video_url, video.url)
  assert.equal(result.thumbnail_url, video.thumbnail)
  assert.equal(result.caption, 'Weekend 🎬\n@alice')
  assert.deepEqual(result.caption_entities[1], {
    type: 'text_link', url, offset: video.title.length + 1, length: 6,
  })
})

test('Instagram share redirects are resolved once and checked before extraction', async t => {
  const exec = extract(t, video)
  const fetch = t.mock.method(globalThis, 'fetch', async () =>
    new Response(null, { status: 302, headers: { location: '/reel/Ab_c/' } }))
  await query('https\\://www\\.instagram.com/share/reel/abc/')
  assert.equal(fetch.mock.calls[0].arguments[1].redirect, 'manual')
  assert.equal(exec.mock.calls[0].arguments[0].at(-1), 'https://www.instagram.com/reel/Ab_c/')
  fetch.mock.mockImplementation(async () =>
    new Response(null, { status: 302, headers: { location: 'https://example.com/reel/abc/' } }))
  t.mock.method(console, 'error', () => {})
  const { results: [result] } = await query('https://www.instagram.com/share/reel/abc/')
  assert.equal(result.type, 'article')
  assert.equal(exec.mock.callCount(), 1)
})

test('TikWM prefers its HD link and resolves relative paths without starting yt-dlp', async t => {
  const exec = extract(t, video)
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({
    code: 0, data: { hdplay: '/hd', play: '/sd', cover: '/image.jpg', title: 'Test' },
  }))
  const { results: [result] } = await query('https://m.tiktok.com/@alice/video/123')
  assert.equal(fetch.mock.calls[0].arguments[0].searchParams.get('url'), 'https://www.tiktok.com/@alice/video/123')
  assert.equal(result.video_url, 'https://www.tikwm.com/hd')
  assert.equal(result.thumbnail_url, 'https://www.tikwm.com/image.jpg')
  assert.equal(exec.mock.callCount(), 0)
})

test('TikWM failures fall back to yt-dlp with a link to the original post', async t => {
  extract(t, video)
  t.mock.method(globalThis, 'fetch', async () => Response.json({ code: -1 }))
  const url = 'https://vm.tiktok.com/AbC123/'
  const { results: [result] } = await query(url)
  assert.equal(result.video_url, video.url)
  assert.equal(result.caption_entities[1].url, url)
})

test('the game returns its Web App button without any media results', async () => {
  const { results, options } = await query('/doom')
  assert.deepEqual(results, [])
  assert.equal(options.cache_time, 0)
  assert.equal(options.button.web_app.url, 'https://example.com/game/')
})

test('unsupported and ambiguous queries never contact an upstream service', async t => {
  const exec = extract(t, video)
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({}))
  for (const input of [
    '', 'look https://x.com/a/status/1', 'https://example.com/reel/abc',
    'https://x.com/a/status/1 https://x.com/b/status/2', 'https://www.tiktok.com/@alice',
    'https://instagram.com.evil.example/reel/abc/', 'https://x.com:1234/a/status/1',
    'https://alice@instagram.com/reel/abc/', 'https://open.spotify.com/track/1',
  ]) {
    assert.equal(await query(input), undefined, input)
  }
  assert.equal(fetch.mock.callCount(), 0)
  assert.equal(exec.mock.callCount(), 0)
})

test('a tweet with no video currently fails before answering', async t => {
  t.mock.method(ytdlp, 'exec', async () => { throw new Error('No video could be found') })
  const answerInlineQuery = t.mock.fn()
  await assert.rejects(
    twitter.handle('https://x.com/jack/status/20', 'query', { answerInlineQuery }),
    /No video could be found/,
  )
  assert.equal(answerInlineQuery.mock.callCount(), 0)
})

test('a TikTok gallery currently mislabels its music as a video', async t => {
  const exec = extract(t, video)
  const music = 'https://v16.tiktokcdn.com/music.mp3'
  t.mock.method(globalThis, 'fetch', async () => Response.json({
    code: 0, data: { play: music, music, images: ['/photo'], cover: '/cover.webp' },
  }))
  const { results: [result] } = await query('https://www.tiktok.com/@alice/photo/123')
  assert.equal(exec.mock.callCount(), 0)
  assert.equal(result.video_url, music)
  assert.equal(result.mime_type, 'video/mp4')
})

test('an X playlist currently loses its individual video entries', async t => {
  extract(t, { _type: 'playlist', entries: [video, video] })
  const { results } = await query('https://x.com/alice/status/123')
  assert.deepEqual(results.map(result => result.type), ['article'])
})
