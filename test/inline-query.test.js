import assert from 'node:assert/strict'
import test from 'node:test'
import ytdlp from 'yt-dlp-exec'
import { exampleVideo, mediaResponse, mockExtraction } from './media-fixtures.js'
import { createInlineResolver } from '../dist/inline-query.js'
import { createMediaAnswer } from '../dist/results.js'

const query = createInlineResolver('https://example.com/game/')

test('escaped X links retain query parameters, video and UTF-16 caption offsets', async t => {
  t.mock.method(globalThis, 'fetch', mediaResponse)
  const exec = mockExtraction(t, exampleVideo)
  const { results: [result] } = await query('  https\\://x\\.com/alice/status/123?a=1#fragment  ')
  const url = 'https://x.com/alice/status/123?a=1'
  assert.equal(exec.mock.calls[0].arguments[0].at(-1), url)
  assert.equal(result.type, 'video')
  assert.equal(result.video_url, exampleVideo.url)
  assert.equal(result.thumbnail_url, exampleVideo.thumbnail)
  assert.equal(result.caption, 'Weekend 🎬\n@alice')
  assert.deepEqual(result.caption_entities[1], {
    type: 'text_link', url, offset: exampleVideo.title.length + 1, length: 6,
  })
})

test('Instagram share redirects are resolved once and checked before extraction', async t => {
  const exec = mockExtraction(t, exampleVideo)
  const fetch = t.mock.method(globalThis, 'fetch', async url =>
    url.hostname === 'www.instagram.com'
      ? new Response(null, { status: 302, headers: { location: '/reel/Ab_c/' } })
      : mediaResponse(url))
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
  const exec = mockExtraction(t, exampleVideo)
  const fetch = t.mock.method(globalThis, 'fetch', async url => url.pathname !== '/api/' ? mediaResponse(url) : Response.json({
    code: 0, data: { hdplay: '/hd', play: '/sd', cover: '/image.jpg', title: 'Test' },
  }))
  const { results: [result] } = await query('https://m.tiktok.com/@alice/video/123')
  assert.equal(fetch.mock.calls[0].arguments[0].searchParams.get('url'), 'https://www.tiktok.com/@alice/video/123')
  assert.equal(result.video_url, 'https://www.tikwm.com/hd')
  assert.equal(result.thumbnail_url, 'https://www.tikwm.com/image.jpg')
  assert.equal(exec.mock.callCount(), 0)
})

test('TikWM failures fall back to yt-dlp with a link to the original post', async t => {
  mockExtraction(t, exampleVideo)
  t.mock.method(globalThis, 'fetch', async url => url.pathname === '/api/' ? Response.json({ code: -1 }) : mediaResponse(url))
  const url = 'https://vm.tiktok.com/AbC123/'
  const { results: [result] } = await query(url)
  assert.equal(result.video_url, exampleVideo.url)
  assert.equal(result.caption_entities[1].url, url)
})

test('the game returns its Web App button without any media results', async () => {
  const { results, options } = await query('/doom')
  assert.deepEqual(results, [])
  assert.equal(options.cache_time, 0)
  assert.equal(options.button.web_app.url, 'https://example.com/game/')
})

test('a complete Spotify article keeps normal caching while a link-only article disables it', async t => {
  const playlist = 'https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M'
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({ title: 'Weekend' }))
  const card = await query(playlist)
  const link = await query('https://www.tiktok.com/@alice/photo/123')
  assert.equal(card.results[0].type, 'article')
  assert.equal(link.results[0].type, 'article')
  assert.equal(card.options?.cache_time, undefined)
  assert.equal(link.options.cache_time, 0)
  assert.equal(fetch.mock.callCount(), 1)
})

test('an unavailable Instagram photo returns an uncached link to the original post', async t => {
  const url = 'https://www.instagram.com/p/ABC/'
  mockExtraction(t, { formats: [], thumbnail: 'https://scontent.cdninstagram.com/photo.jpg' })
  t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 403 }))
  const { results: [result], options } = await query(url)
  assert.equal(result.type, 'article')
  assert.equal(result.input_message_content.entities[1].url, url)
  assert.equal(options.cache_time, 0)
})

test('unsupported and ambiguous queries never contact an upstream service', async t => {
  const exec = mockExtraction(t, exampleVideo)
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({}))
  for (const input of [
    '', 'https://x.com/alice/status/123/video/0', 'look https://x.com/a/status/1', 'https://example.com/reel/abc',
    'https://x.com/a/status/1 https://x.com/b/status/2', 'https://www.tiktok.com/@alice',
    'https://instagram.com.evil.example/reel/abc/', 'https://x.com:1234/a/status/1',
    'https://alice@instagram.com/reel/abc/', 'https://open.spotify.com/track/1',
  ]) {
    assert.equal(await query(input), undefined, input)
  }
  assert.equal(fetch.mock.callCount(), 0)
  assert.equal(exec.mock.callCount(), 0)
})

test('no video or a failed extraction returns a non-cached link without leaking error text', async t => {
  const log = t.mock.method(console, 'error', () => {})
  const url = 'https://x.com/jack/status/20'
  t.mock.method(ytdlp, 'exec', async () => { throw new Error('private data') })
  const { results: [result], options } = await query(url)
  assert.equal(result.type, 'article')
  assert.equal(result.input_message_content.entities[1].url, url)
  assert.equal(options.cache_time, 0)
  assert.doesNotMatch(JSON.stringify(log.mock.calls), /private data/)
})

test('TikTok galleries keep a link even when TikWM advertises the music as play', async t => {
  const music = 'https://v16.tiktokcdn.com/music.mp3'
  const exec = mockExtraction(t, exampleVideo)
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({
    code: 0, data: { play: music, music, images: ['/photo'], cover: '/cover.webp' },
  }))
  for (const url of ['https://www.tiktok.com/@alice/photo/123', 'https://vm.tiktok.com/AbC123/']) {
    const { results: [result], options } = await query(url)
    assert.equal(result.type, 'article')
    assert.equal(options.cache_time, 0)
    assert.equal(result.input_message_content.entities[1].url, url)
  }
  assert.equal(fetch.mock.callCount(), 1)
  assert.equal(exec.mock.callCount(), 0)
})

test('broken TikWM links and a forbidden yt-dlp fallback never become video cards', async t => {
  const exec = mockExtraction(t, exampleVideo)
  t.mock.method(globalThis, 'fetch', async url => {
    if (url.pathname === '/api/') return Response.json({
      code: 0, data: { hdplay: '/bad', play: '/bad', wmplay: '/blocked', cover: '/cover.jpg' },
    })
    if (url.pathname.endsWith('.jpg')) return mediaResponse(url)
    return new Response('Forbidden', { status: 403 })
  })
  const url = 'https://www.tiktok.com/@alice/video/123'
  const { results: [result], options } = await query(url)
  assert.equal(exec.mock.callCount(), 1)
  assert.equal(result.type, 'article')
  assert.equal(result.input_message_content.entities[1].url, url)
  assert.equal(options.cache_time, 0)
})

test('video titles keep emoji intact and reserved paths do not mask the uploader', async t => {
  t.mock.method(globalThis, 'fetch', mediaResponse)
  mockExtraction(t, { ...exampleVideo, title: 'a'.repeat(255) + '😀', uploader_id: 'Alice' })
  const { results: [result] } = await query('https://x.com/statuses/20')
  assert.equal(result.title, 'a'.repeat(255))
  assert.equal(result.caption.split('\n')[1], '@Alice')
})

test('a failed media check preserves the requested attachment and query parameters', async t => {
  const url = new URL('https://x.com/alice/status/123/video/2?t=abc')
  const info = { ...exampleVideo, webpage_url: 'https://x.com/alice/status/123' }
  const fetch = t.mock.method(globalThis, 'fetch', async target =>
    target.href === exampleVideo.url ? new Response(null, { status: 403 }) : mediaResponse(target))
  const { results: [result], options } = await createMediaAnswer('twitter', info, url)
  assert.equal(options.cache_time, 0)
  assert.equal(fetch.mock.calls.at(-1).arguments[0].href, exampleVideo.url)
  assert.equal(result.type, 'article')
  assert.equal(result.input_message_content.entities[1].url, url.href)
})

test('short TikTok links keep the valid author when the first username is malformed', async t => {
  const exec = mockExtraction(t, exampleVideo)
  const authors = [{ unique_id: '', uniqueId: 'alice' }, { unique_id: 123, uniqueId: 'bob' }]
  t.mock.method(globalThis, 'fetch', async url => url.pathname === '/api/' ? Response.json({
    code: 0, data: { title: 42, author: authors.shift(), play: '/clip.mp4', cover: '/cover.jpg' },
  }) : mediaResponse(url))
  for (const username of ['alice', 'bob']) {
    const { results: [result] } = await query('https://vm.tiktok.com/AbC123/')
    assert.equal(result.title, 'TikTok Video')
    assert.equal(result.caption.split('\n')[1], `@${username}`)
  }
  assert.equal(exec.mock.callCount(), 0)
})

test('upstream failures log the source without disclosing raw error details', async t => {
  const log = t.mock.method(console, 'error', () => {})
  t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 503 }))
  t.mock.method(ytdlp, 'exec', async () => { throw new Error('private data') })
  for (const url of ['https://vm.tiktok.com/AbC123/', 'https://www.instagram.com/reel/abc/']) {
    const { results: [result] } = await query(url)
    assert.equal(result.type, 'article')
  }
  assert.deepEqual(log.mock.calls.map(call => call.arguments[0]), ['TikWM', 'tiktok', 'instagram'])
  assert.equal(log.mock.calls[0].arguments[1].status, 503)
  assert.doesNotMatch(JSON.stringify(log.mock.calls), /private data/)
})

for (const url of ['https://x.com/alice/status/123', 'https://www.instagram.com/p/ABC/']) {
  test('returns available videos in post order for ' + url, async t => {
    const second = { ...exampleVideo, url: 'https://video.twimg.com/second.mp4' }
    const blocked = { ...exampleVideo, url: 'https://video.twimg.com/blocked.mp4' }
    const exec = mockExtraction(t, { _type: 'playlist', entries: [
      exampleVideo, null, { ext: 'jpg' }, { formats: {} }, blocked, second,
    ] })
    t.mock.method(globalThis, 'fetch', async url =>
      url.pathname === '/blocked.mp4' ? new Response(null, { status: 403 }) : mediaResponse(url))
    const { results } = await query(url)
    assert.deepEqual(results.map(result => result.video_url), [exampleVideo.url, second.url])
    assert.notEqual(results[0].id, results[1].id)
    const args = exec.mock.calls[0].arguments[0]
    assert.equal(args.includes('--no-playlist'), false)
    assert.ok(args.includes('--ignore-no-formats-error'))
  })
}

test('a slow last attachment cannot discard the verified videos from earlier batches', async t => {
  const entries = [1, 2, 3, 4, 5, 6, 7].map(n => ({
    ...exampleVideo, url: `https://video.twimg.com/${n}.mp4`,
  }))
  mockExtraction(t, { _type: 'playlist', entries })
  const budget = new AbortController()
  t.mock.method(AbortSignal, 'timeout', () => budget.signal, { times: 1 })
  const requests = []
  t.mock.method(globalThis, 'fetch', async target => {
    requests.push(target.pathname)
    if (target.pathname === '/4.mp4') budget.abort(new DOMException('Expired', 'TimeoutError'))
    return mediaResponse(target)
  })
  const { results } = await query('https://x.com/alice/status/123')
  assert.ok(requests.includes('/4.mp4'))
  assert.ok(!requests.includes('/7.mp4'))
  assert.deepEqual(results.map(item => item.video_url), entries.slice(0, 3).map(item => item.url))
})

test('X counts photos when selecting a video and never substitutes media from a quoted post', async t => {
  const url = 'https://x.com/alice/status/123/video/2?s=20'
  const exec = mockExtraction(t, exampleVideo)
  const second = {
    type: 'video',
    media_url_https: exampleVideo.thumbnail,
    expanded_url: 'https://twitter.com/statuses/123/video/2/',
    video_info: { variants: [
      { content_type: 'video/mp4', bitrate: 300, url: 'https://video.twimg.com/low.mp4' },
      { content_type: 'video/mp4', bitrate: 900, url: exampleVideo.url },
    ] },
  }
  const post = { id_str: '123', mediaDetails: [{ type: 'photo' }, second] }
  const fetch = t.mock.method(globalThis, 'fetch', async target =>
    target.hostname === 'cdn.syndication.twimg.com' ? Response.json(post) : mediaResponse(target))
  const { results: [result] } = await query(url)
  assert.equal(fetch.mock.calls[0].arguments[0].searchParams.get('id'), '123')
  assert.equal(result.video_url, exampleVideo.url)
  assert.equal(result.caption_entities[1].url, url)

  for (const other of [
    { ...post, id_str: '999' },
    { ...post, mediaDetails: [second, { type: 'photo' }] },
    { ...post, mediaDetails: [second, { ...second, expanded_url: url.replace('/123/', '/999/') }] },
    { ...post, mediaDetails: [second], quoted_tweet: post },
  ]) {
    fetch.mock.mockImplementation(async () => Response.json(other))
    const fallback = await query(url)
    assert.equal(fallback.results[0].type, 'article')
    assert.equal(fallback.results[0].input_message_content.entities[1].url, url)
    assert.equal(fallback.options.cache_time, 0)
  }
  assert.equal(exec.mock.callCount(), 0)
})

test('a playlist with no usable videos returns one link', async t => {
  mockExtraction(t, { _type: 'playlist', entries: [{ title: 'Image' }] })
  const url = 'https://www.instagram.com/p/ABC/'
  const { results, options } = await query(url)
  assert.equal(options.cache_time, 0)
  assert.equal(results.length, 1)
  assert.equal(results[0].input_message_content.entities[1].url, url)
})

test('a single Instagram image post can use its verified display JPEG', async t => {
  const image = 'https://scontent.cdninstagram.com/photo.jpg'
  const exec = mockExtraction(t, { _type: 'video', formats: [], thumbnail: image, description: 'Photo' })
  t.mock.method(globalThis, 'fetch', mediaResponse)
  const { results: [result] } = await query('https://www.instagram.com/p/ABC/')
  assert.equal(result.type, 'photo')
  assert.equal(result.photo_url, image)
  assert.ok(exec.mock.calls[0].arguments[0].includes('--ignore-no-formats-error'))
  const reel = await query('https://www.instagram.com/reel/ABC/')
  assert.equal(reel.results[0].type, 'article')
})

test('a shared Instagram photo uses the verified redirect to identify the post', async t => {
  const share = 'https://www.instagram.com/share/abc/'
  const image = 'https://scontent.cdninstagram.com/photo.jpg'
  const exec = mockExtraction(t, { formats: [], thumbnail: image })
  t.mock.method(globalThis, 'fetch', async target => target.href === share
    ? new Response(null, { status: 302, headers: { location: '/p/ABC/' } })
    : mediaResponse(target))
  const { results: [result] } = await query(share)
  assert.equal(exec.mock.calls[0].arguments[0].at(-1), 'https://www.instagram.com/p/ABC/')
  assert.equal(result.photo_url, image)
  assert.equal(result.caption_entities[1].url, share)
})

test('Instagram photos are distinguished from temporary extraction failures', async t => {
  t.mock.method(ytdlp, 'exec', async () => {
    throw Object.assign(new Error(), { stderr: 'ERROR: There is no video in this post' })
  })
  const { results: [result] } = await query('https://www.instagram.com/p/Photo/')
  assert.equal(result.title, 'This post has no video.')
})

test('TikWM tries the next direct video when its first HD link is broken', async t => {
  const exec = mockExtraction(t, exampleVideo)
  t.mock.method(globalThis, 'fetch', async url => {
    if (url.pathname === '/api/') return Response.json({
      code: 0, data: { hdplay: '/bad', play: '/working', wmplay: '/last', cover: '/cover.jpg' },
    })
    if (url.pathname === '/bad') return new Response('Forbidden', { status: 403 })
    return mediaResponse(url)
  })
  const { results: [result] } = await query('https://www.tiktok.com/@alice/video/123')
  assert.equal(result.video_url, 'https://www.tikwm.com/working')
  assert.equal(exec.mock.callCount(), 0)
})

test('caps the number of playlist entries before contacting media hosts', async t => {
  const entries = Array.from({ length: 51 }, (_, index) => ({ ...exampleVideo, title: String(index) }))
  const exec = mockExtraction(t, { _type: 'playlist', entries })
  const fetch = t.mock.method(globalThis, 'fetch', mediaResponse)
  const { results } = await query('https://x.com/alice/status/123')
  const args = exec.mock.calls[0].arguments[0]
  assert.equal(args[args.indexOf('--playlist-end') + 1], '50')
  assert.equal(results.length, 50)
  assert.equal(results.at(-1).title, '49')
  assert.equal(fetch.mock.callCount(), 100)
})

test('refreshes a truncated TikWM video once within the same source job', async t => {
  const exec = mockExtraction(t, exampleVideo)
  let lookups = 0
  t.mock.method(globalThis, 'fetch', async url => {
    if (url.pathname === '/api/') {
      const play = ++lookups === 1 ? '/short' : '/complete'
      return Response.json({ code: 0, data: { size: 2953029, play, cover: '/cover.jpg' } })
    }
    if (url.pathname === '/short') {
      return new Response(Buffer.alloc(20), {
        status: 206,
        headers: { 'Content-Type': 'video/mp4', 'Content-Range': 'bytes 0-19/20' },
      })
    }
    return mediaResponse(url)
  })
  const { results: [result] } = await query('https://www.tiktok.com/embed/v2/123')
  assert.equal(result.video_url, 'https://www.tikwm.com/complete')
  assert.equal(lookups, 2)
  assert.equal(exec.mock.callCount(), 0)
})

test('a refreshed TikWM cover can recover a video that was never probed', async t => {
  const exec = mockExtraction(t, exampleVideo)
  const requests = []
  let cover = '/expired.jpg'
  t.mock.method(globalThis, 'fetch', async url => {
    requests.push(url.pathname)
    if (url.pathname === '/api/') {
      return Response.json({ code: 0, data: { size: 2000, play: '/movie.mp4', cover } })
    }
    if (url.pathname === '/expired.jpg') {
      cover = '/valid.jpg'
      return new Response(null, { status: 403 })
    }
    return mediaResponse(url)
  })
  const { results: [result] } = await query('https://www.tiktok.com/@alice/video/123')
  assert.equal(result.video_url, 'https://www.tikwm.com/movie.mp4')
  assert.deepEqual(requests, ['/api/', '/expired.jpg', '/api/', '/valid.jpg', '/movie.mp4'])
  assert.equal(exec.mock.callCount(), 0)
})

test('a repeated TikWM candidate is skipped and the job continues to yt-dlp', async t => {
  const exec = mockExtraction(t, exampleVideo)
  let probes = 0
  let lookups = 0
  t.mock.method(globalThis, 'fetch', async url => {
    if (url.pathname === '/api/') {
      lookups++
      return Response.json({ code: 0, data: { size: 2000, play: '/bad', cover: '/cover.jpg' } })
    }
    if (url.pathname === '/bad') {
      probes++
      return new Response(null, { status: 403 })
    }
    return mediaResponse(url)
  })
  const { results: [result] } = await query('https://www.tiktok.com/@alice/video/123')
  assert.equal(result.video_url, exampleVideo.url)
  assert.equal(lookups, 2)
  assert.equal(probes, 1)
  assert.equal(exec.mock.callCount(), 1)
})
