import assert from 'node:assert/strict'
import { parseSource } from '../dist/urls.js'

export function checkSourceAnswer(input, { results, options, fallback }, videoId) {
  const { platform, url } = parseSource(input)
  assert.notEqual(fallback, 'timeout', 'Source timed out')
  assert.notEqual(fallback, 'rateLimited', 'Source rate limit reached')
  assert.equal(new Set(results.map(result => result.id)).size, results.length)

  return results.map(result => {
    if (result.type === 'video') {
      assert.equal(result.mime_type, 'video/mp4')
      assert.ok(result.video_url && result.thumbnail_url)
      if (videoId) {
        const path = new URL(result.video_url).pathname
        assert.ok(path.startsWith(`/ext_tw_video/${videoId}/`), 'Wrong X video attachment')
      }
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
      assert.ok(content.link_preview_options.url === url.href, 'Wrong Spotify resource')
      return 'spotify'
    }
    const link = content.entities?.find(entity => entity.type === 'text_link')
    assert.ok(link?.url === url.href, 'Wrong fallback URL')
    assert.equal(options?.cache_time, 0)
    if (platform === 'spotify') assert.equal(fallback, 'notFound', 'Expected a missing Spotify resource')
    if (fallback === 'failed') return 'unverified'
    return 'link'
  }).join(',')
}
