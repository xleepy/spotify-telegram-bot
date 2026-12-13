import assert from 'node:assert/strict'
import test from 'node:test'
import ytdlp from 'yt-dlp-exec'
import { createMediaResult } from '../dist/results.js'
import { extractMedia } from '../dist/media.js'
import { getBestVideoUrl } from '../dist/utils.js'

const reel = new URL('https://www.instagram.com/reel/Dgp_TugKW6e/')
const silent = {
  url: 'https://example.com/silent.mp4',
  protocol: 'https',
  ext: 'mp4',
  acodec: 'none',
}
const dash = {
  ...silent,
  url: 'https://example.com/dash.mp4',
  format_id: 'dash-123v',
  container: 'mp4_dash',
  vcodec: 'vp09',
  height: 1920,
}
const audio = { ext: 'm4a', vcodec: 'none', acodec: 'mp4a.40.5' }
const thumbnail = 'https://example.com/cover.jpg'

function instagramResult(info) {
  return createMediaResult('instagram', { thumbnail, ...info }, reel)
}

test('only Instagram requests IPv4 from yt-dlp', async t => {
  const exec = t.mock.method(ytdlp, 'exec', async () => ({ stdout: '{}' }))
  const urls = {
    instagram: reel,
    twitter: new URL('https://x.com/example/status/1'),
    tiktok: new URL('https://www.tiktok.com/@example/video/1'),
  }

  for (const [platform, url] of Object.entries(urls)) {
    await extractMedia(platform, url)
    const [args] = exec.mock.calls.at(-1).arguments
    assert.deepEqual(args.slice(-2), ['--', url.href])
    assert.equal(args.includes('--force-ipv4'), platform === 'instagram', platform)
  }
})

test('a silent Reel uses the standalone MP4 even when yt-dlp picks a higher DASH stream', () => {
  const result = instagramResult({ ...dash, formats: [silent, dash] })
  assert.equal(result.type, 'video')
  assert.equal(result.video_url, silent.url)
  assert.equal(result.thumbnail_url, thumbnail)
})

test('a separate audio track prevents sending just the video track', () => {
  assert.equal(instagramResult({ formats: [silent, audio] }).type, 'article')
  assert.equal(instagramResult({ formats: [silent], requested_formats: [dash, audio] }).type, 'article')
})

test('a complete MP4 still takes priority over a silent stream', () => {
  const complete = { ...silent, url: 'https://example.com/full.mp4', acodec: 'aac', height: 720 }
  const result = instagramResult({ ...dash, formats: [dash, silent, audio, complete] })
  assert.equal(result.video_url, complete.url)
})

test('a silent Reel still needs a standalone video and a thumbnail', () => {
  assert.equal(instagramResult(dash).type, 'article')
  assert.equal(instagramResult({ ...silent, url: 'https://example.com/list.m3u8' }).type, 'article')
  assert.equal(instagramResult({ ...silent, thumbnail: undefined }).type, 'article')
})

test('other platforms still reject silent MP4s', () => {
  assert.equal(getBestVideoUrl(silent), null)
  const tweet = new URL('https://x.com/example/status/1')
  assert.equal(createMediaResult('twitter', { ...silent, thumbnail }, tweet).type, 'article')
})
