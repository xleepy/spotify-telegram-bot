import 'dotenv/config'
import assert from 'node:assert/strict'
import test from 'node:test'
import { createInlineHandler } from '../dist/inline-query.js'

const samples = [
  ['X text-only post', 'https://twitter.com/jack/status/20', 'link'],
  ['X post with two videos', 'https://twitter.com/primevideouk/status/1578401165338976258', 'video,video'],
  ['X unavailable attachment index', 'https://twitter.com/primevideouk/status/1578401165338976258/video/2', 'link'],
  ['X explicit second video', 'https://twitter.com/CTVJLaidlaw/status/1600649710662213632/video/2', 'video'],
  ['X unsupported attachment', 'https://twitter.com/MoniqueCamarra/status/1550101959377551360', 'link'],
  ['Instagram Reel', 'https://www.instagram.com/reel/Dgp_TugKW6e/', 'video'],
  ['Instagram carousel', 'https://www.instagram.com/p/BQ0eAlwhDrw/', 'video,video,video'],
  ['Instagram silent Reel', 'https://www.instagram.com/reel/Chunk8-jurw/', 'video'],
  ['Instagram single image', 'https://www.instagram.com/p/BsOGulcndj-/', 'photo'],
  ['Instagram share to unavailable Reel', 'https://www.instagram.com/share/reel/_69O6RoGd', 'link'],
  ['Instagram unavailable Reel', 'https://www.instagram.com/reel/DB0YWyzPdcX/', 'link'],
  ['TikTok video', 'https://www.tiktok.com/@patroxofficial/video/6742501081818877190?langCountry=en', 'video'],
  ['TikTok embedded example', 'https://www.tiktok.com/@scout2015/video/6718335390845095173', 'video'],
  ['Expired vm.tiktok.com link', 'https://vm.tiktok.com/ZTR45GpSF/', 'link'],
  ['Expired TikTok share link', 'https://www.tiktok.com/t/ZTRC5xgJp', 'link'],
  ['TikTok photo gallery', 'https://www.tiktok.com/@chillezy/photo/7240568259186019630', 'link'],
  ['TikTok embed path', 'https://www.tiktok.com/embed/v2/6718335390845095173', 'video'],
  ['TikTok mobile host', 'https://m.tiktok.com/@scout2015/video/6718335390845095173', 'video'],
  ['TikTok large file', 'https://www.tiktok.com/@tatemcrae/video/7107337212743830830', 'link', 'video'],
  ['Spotify track', 'https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT', 'spotify'],
  ['Spotify international embed', 'https://open.spotify.com/intl-de/embed/track/4cOdK2wGLETKBW3PvgPWqT?si=example', 'spotify'],
  ['Spotify album', 'https://open.spotify.com/album/4aawyAB9vmqN3uQ7FjRGTy', 'spotify'],
  ['Spotify editorial playlist', 'https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M', 'spotify'],
  ['Spotify public playlist', 'https://open.spotify.com/playlist/3cEYpjA9oz9GiPac4AsH4n', 'spotify'],
  ['Spotify missing track', 'https://open.spotify.com/track/0000000000000000000000', 'link'],
]

function resultKind(result) {
  if (result.type === 'video') {
    assert.equal(result.mime_type, 'video/mp4')
    assert.ok(result.video_url && result.thumbnail_url)
    return 'video'
  }
  if (result.type === 'photo') {
    assert.ok(result.photo_url && result.thumbnail_url)
    return 'photo'
  }

  assert.equal(result.type, 'article')
  const content = result.input_message_content
  if (content.link_preview_options?.url) {
    assert.ok(result.title && content.message_text.includes('Spotify'))
    return 'spotify'
  }
  assert.ok(content.entities?.some(entity => entity.type === 'text_link' && entity.url))
  return 'link'
}

for (const [label, url, ...expected] of samples) {
  test(label, { timeout: 12_000 }, async t => {
    const { results, options } = await new Promise(resolve => {
      const handle = createInlineHandler({
        async answerInlineQuery(id, results, options) {
          resolve({ results, options })
        },
      })
      handle(1, 'sample', url)
    })
    const actual = results.map(resultKind).join(',')
    t.diagnostic(actual)
    assert.ok(expected.includes(actual), `Expected ${expected.join(' or ')}, received ${actual}`)
    if (actual === 'link') assert.equal(options.cache_time, 0)
    assert.equal(new Set(results.map(result => result.id)).size, results.length)
  })
}
