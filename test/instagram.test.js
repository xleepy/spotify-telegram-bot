import assert from 'node:assert/strict'
import test from 'node:test'
import ytdlp from 'yt-dlp-exec'
import { createMediaAnswer } from '../dist/results.js'
import { extractMedia } from '../dist/media.js'
import { mediaResponse } from './media-fixtures.js'
import { getVideoCandidates } from '../dist/utils.js'

const reel = new URL('https://www.instagram.com/reel/Dgp_TugKW6e/')
const silent = {
  url: 'https://scontent.cdninstagram.com/silent.mp4',
  protocol: 'https',
  ext: 'mp4',
  acodec: 'none',
}
const dash = {
  ...silent,
  url: 'https://scontent.cdninstagram.com/dash.mp4',
  format_id: 'dash-123v',
  container: 'mp4_dash',
  vcodec: 'vp09',
  height: 1920,
}
const audio = { ext: 'm4a', vcodec: 'none', acodec: 'mp4a.40.5' }
const thumbnail = 'https://scontent.cdninstagram.com/cover.jpg'

async function instagramResult(info) {
  const { results: [result] } = await createMediaAnswer('instagram', { thumbnail, ...info }, reel)
  return result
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

test('a silent Reel uses the standalone MP4 even when yt-dlp picks a higher DASH stream', async t => {
  t.mock.method(globalThis, 'fetch', mediaResponse)
  const result = await instagramResult({ ...dash, formats: [silent, dash] })
  assert.equal(result.type, 'video')
  assert.equal(result.video_url, silent.url)
  assert.equal(result.thumbnail_url, thumbnail)
})

test('a separate audio track prevents sending just the video track', async t => {
  t.mock.method(globalThis, 'fetch', mediaResponse)
  assert.equal((await instagramResult({ formats: [silent, audio] })).type, 'article')
  assert.equal((await instagramResult({ formats: [silent], requested_formats: [dash, audio] })).type, 'article')
})

test('a complete MP4 still takes priority over a silent stream', async t => {
  t.mock.method(globalThis, 'fetch', mediaResponse)
  const complete = { ...silent, url: 'https://scontent.cdninstagram.com/full.mp4', acodec: 'aac', height: 720 }
  const result = await instagramResult({ ...dash, formats: [dash, silent, audio, complete] })
  assert.equal(result.video_url, complete.url)
})

test('a silent Reel still needs a standalone video and a thumbnail', async t => {
  t.mock.method(globalThis, 'fetch', mediaResponse)
  assert.equal((await instagramResult(dash)).type, 'article')
  assert.equal((await instagramResult({ ...silent, url: 'https://scontent.cdninstagram.com/list.m3u8' })).type, 'article')
  assert.equal((await instagramResult({ ...silent, thumbnail: undefined })).type, 'article')
})

test('other platforms still reject silent MP4s', async t => {
  t.mock.method(globalThis, 'fetch', mediaResponse)
  assert.deepEqual(getVideoCandidates(silent), [])
  const tweet = new URL('https://x.com/example/status/1')
  const { results: [result] } = await createMediaAnswer('twitter', { ...silent, thumbnail }, tweet)
  assert.equal(result.type, 'article')
})
