import { randomUUID } from 'node:crypto'
import { getTikwmPost } from '../api/tikwm.js'
import { extractMedia } from '../media.js'
import { createMediaResult, createVideoResult } from '../results.js'
import { extractUsernameFromUrl, pickUsername } from '../utils.js'

export async function resolveTikTok(url: URL) {
  const post = await getTikwmPost(url).catch(() => undefined)
  if (post) {
    const { author, video, thumbnail } = post
    const title = (post.title || author?.nickname || 'TikTok Video').slice(0, 256)
    const username = extractUsernameFromUrl(url.href) ?? pickUsername(author?.unique_id, author?.uniqueId)
    return createVideoResult({ title, url: url.href, username, video, thumbnail })
  }
  const info = await extractMedia('tiktok', url).catch(() => undefined)
  if (!info) {
    const title = 'Failed to fetch TikTok video. The link may be private or unavailable.'
    return {
      type: 'article' as const,
      id: randomUUID(),
      title,
      input_message_content: { message_text: title },
    }
  }
  return createMediaResult('tiktok', info, url)
}
