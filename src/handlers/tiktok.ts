import { randomUUID } from 'node:crypto'
import { getTikwmPost } from '../api/tikwm.js'
import { logFailure } from '../failures.js'
import { extractMedia } from '../media.js'
import { createMediaResult, createVideoResult, mediaTitle } from '../results.js'
import { extractUsernameFromUrl } from '../utils.js'

export async function resolveTikTok(url: URL) {
  const post = await getTikwmPost(url).catch(error => logFailure('TikWM', error))
  if (post) {
    const { author, video, thumbnail } = post
    const title = mediaTitle(post.title, 'TikTok Video')
    const username = extractUsernameFromUrl(url.href) ?? author
    return createVideoResult({ title, url: url.href, username, video, thumbnail })
  }
  const info = await extractMedia('tiktok', url).catch(error => logFailure('tiktok', error))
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
