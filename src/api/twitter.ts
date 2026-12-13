import { withTimeout } from '../timeout.js'
import { parseMediaUrl } from '../urls.js'
import { pickUsername } from '../utils.js'

export function twitterAttachment(url: URL) {
  const match = url.pathname.match(/\/(\d+)\/video\/(\d+)\/?$/)
  if (match) return { id: match[1], slot: match[2] }
}

export async function getTwitterAttachment({ id, slot }: { id: string, slot: string }, signal?: AbortSignal) {
  const endpoint = new URL('https://cdn.syndication.twimg.com/tweet-result')
  endpoint.searchParams.set('id', id)
  endpoint.searchParams.set('token', (Number(id) / 1e15 * Math.PI).toString(36).replace(/[0.]/g, ''))
  const response = await fetch(endpoint, { redirect: 'error', signal: withTimeout(4_000, signal) })
  if (!response.ok) {
    await response.body?.cancel()
    if (response.status === 404) return
    throw Object.assign(new Error('X attachment request failed'), { status: response.status })
  }

  const post = await response.json()
  if (post?.id_str !== id || !Array.isArray(post.mediaDetails)) return
  // X numbers all attachments, including photos. Quoted posts have their own media list.
  const media = post.mediaDetails[Number(slot) - 1]
  if (media?.type !== 'video' && media?.type !== 'animated_gif') return
  if (typeof media.expanded_url === 'string') {
    const target = parseMediaUrl('twitter', media.expanded_url)
    const expanded = target && twitterAttachment(target)
    if (expanded?.id !== id || expanded.slot !== slot) return
  }
  const thumbnail = media.media_url_https
  const variants = media.video_info?.variants
  if (typeof thumbnail !== 'string' || !Array.isArray(variants)) return
  const candidates = variants
    .filter(item => item?.content_type === 'video/mp4' && typeof item.url === 'string')
    .sort((a, b) => (b.bitrate ?? 0) - (a.bitrate ?? 0))
    .map(item => item.url)
  return { candidates, thumbnail, title: post.text, username: pickUsername(post.user?.screen_name) }
}
