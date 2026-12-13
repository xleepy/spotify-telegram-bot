import { getTikwmPost } from '../api/tikwm.js'
import { logFailure } from '../failures.js'
import { extractMedia } from '../media.js'
import { findAvailableVideo } from '../media-probe.js'
import { createMediaArticle, createMediaResult, createVideoResult, mediaTitle } from '../results.js'
import { extractUsernameFromUrl, pickUsername } from '../utils.js'

export async function resolveTikTok(url: URL, signal?: AbortSignal) {
  if (url.pathname.includes('/photo/')) {
    return createMediaArticle('TikTok photos', url.href, extractUsernameFromUrl(url.href))
  }

  const post = await getTikwmPost(url, signal).catch(error => {
    signal?.throwIfAborted()
    logFailure('TikWM', error)
  })
  if (post) {
    const title = mediaTitle(post.title, post.gallery ? 'TikTok photos' : 'TikTok Video')
    const username = extractUsernameFromUrl(url.href) ?? pickUsername(post.author)
    if (post.gallery) return createMediaArticle(title, url.href, username)

    const { thumbnail, candidates } = post
    if (thumbnail) {
      const video = await findAvailableVideo(candidates, thumbnail, signal)
      if (video) return createVideoResult({ title, url: url.href, username, video, thumbnail })
    }
  }

  const info = await extractMedia('tiktok', url, signal)
  return createMediaResult('tiktok', info, url, signal)
}
