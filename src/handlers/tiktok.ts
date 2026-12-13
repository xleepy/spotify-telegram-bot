import { getTikwmPost } from '../api/tikwm.js'
import { logFailure } from '../failures.js'
import { extractMedia } from '../media.js'
import { findAvailableVideo, MAX_VIDEO_BYTES } from '../media-probe.js'
import { createMediaArticle, createMediaResult, createVideoResult, mediaTitle } from '../results.js'
import { extractUsernameFromUrl } from '../utils.js'

export function isTikTokGallery(url: URL) {
  return url.pathname.includes('/photo/')
}

async function resolveTikwm(url: URL, signal?: AbortSignal) {
  const tried = new Set<string>()
  for (let attempt = 0; attempt < 2; attempt++) {
    const post = await getTikwmPost(url, signal)
    if (!post) return
    const title = mediaTitle(post.title, post.gallery ? 'TikTok photos' : 'TikTok Video')
    const username = extractUsernameFromUrl(url.href) ?? post.author
    if (post.gallery) return createMediaArticle(title, url.href, username)

    const { thumbnail, size } = post
    const candidates = post.candidates.filter(candidate => !tried.has(candidate))
    if (!thumbnail || !candidates.length) return
    const video = await findAvailableVideo(candidates, thumbnail, signal, candidate => tried.add(candidate))
    if (video) return createVideoResult({ title, url: url.href, username, video, thumbnail })

    // TikWM can advertise a full video while a CDN node serves a truncated file.
    if (!size || size < 0 || size > MAX_VIDEO_BYTES) return
  }
}

export async function resolveTikTok(url: URL, signal?: AbortSignal) {
  if (isTikTokGallery(url)) {
    return createMediaArticle('TikTok photos', url.href, extractUsernameFromUrl(url.href))
  }

  const result = await resolveTikwm(url, signal).catch(error => {
    signal?.throwIfAborted()
    logFailure('TikWM', error)
  })
  if (result) return result

  const { info } = await extractMedia('tiktok', url, signal)
  return createMediaResult('tiktok', info, url, signal)
}
