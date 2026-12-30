import { getTikwmPost } from '../api/tikwm.js'
import { errorStatus, logFailure } from '../failures.js'
import { extractMedia } from '../media.js'
import type { MediaIssue } from '../media-log.js'
import { findAvailableVideo, MAX_VIDEO_BYTES } from '../media-probe.js'
import { createLinkAnswer, createMediaAnswer, createVideoAnswer, mediaTitle } from '../results.js'
import { extractUsernameFromUrl } from '../utils.js'

function galleryLink(url: URL, title: string, username?: string) {
  return createLinkAnswer(title, url.href, [{ stage: 'source', reason: 'gallery' }], username)
}

async function resolveTikwm(url: URL, issues: MediaIssue[], signal?: AbortSignal) {
  const tried = new Set<string>()
  for (let attempt = 0; attempt < 2; attempt++) {
    const post = await getTikwmPost(url, signal)
    if (!post) {
      issues.push({ stage: 'tikwm', reason: 'unavailable' })
      return
    }
    const title = mediaTitle(post.title, post.gallery ? 'TikTok photos' : 'TikTok Video')
    const username = extractUsernameFromUrl(url.href) ?? post.author
    if (post.gallery) return galleryLink(url, title, username)

    const { thumbnail = '', size } = post
    const candidates = post.candidates.filter(candidate => !tried.has(candidate))
    const selection = await findAvailableVideo(candidates, thumbnail, signal, candidate => tried.add(candidate))
    if ('video' in selection) {
      return createVideoAnswer({ title, url: url.href, username, video: selection.video, thumbnail })
    }
    for (const issue of selection.issues) issues.push({ ...issue, provider: 'tikwm' })

    // TikWM can advertise a full video while a CDN node serves a truncated file.
    if (!thumbnail || !candidates.length || !size || size < 0 || size > MAX_VIDEO_BYTES) return
  }
}

async function loadTikTok(url: URL, signal?: AbortSignal) {
  const issues: MediaIssue[] = []
  const result = await resolveTikwm(url, issues, signal).catch(error => {
    signal?.throwIfAborted()
    logFailure('TikWM', error)
    issues.push({ stage: 'tikwm', reason: 'failed', status: errorStatus(error) })
  })
  if (result) return result

  const { info } = await extractMedia('tiktok', url, signal)
  const answer = await createMediaAnswer('tiktok', info, url, signal)
  if ('issues' in answer) return { ...answer, issues: [...issues, ...answer.issues] }
  return answer
}

export const tiktok = {
  localAnswer(url: URL) {
    if (url.pathname.includes('/photo/')) {
      return galleryLink(url, 'TikTok photos', extractUsernameFromUrl(url.href))
    }
  },
  load: loadTikTok,
}
