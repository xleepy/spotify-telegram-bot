import type { InlinePayload } from './api/telegram.js'
import type { ProbeIssue } from './media-probe.js'
import type { MediaPlatform, Source } from './urls.js'

export type LoadIssue =
  | { stage: 'source', reason: 'noVideo' | 'rateLimited' | 'timeout' | 'notFound' | 'failed', status?: number }
  | { stage: 'scheduler', reason: 'timeout' }

export type MediaIssue =
  | LoadIssue
  | (ProbeIssue & { provider?: 'tikwm' })
  | { stage: 'playlist', reason: 'noAvailableVideos' | 'entryFailed' }
  | { stage: 'source', reason: 'gallery' | 'attachmentUnavailable' }
  | { stage: 'tikwm', reason: 'unavailable' | 'failed', status?: number }

interface MediaContext {
  platform: MediaPlatform
  postId?: string
}

export interface MediaDiagnostics {
  media?: MediaContext
  issues?: MediaIssue[]
}

export function mediaContext({ platform, url }: Source): MediaContext | undefined {
  if (platform === 'spotify') return
  const path = url.pathname
  let postId: string | undefined
  if (platform === 'instagram' && !path.startsWith('/share/')) {
    postId = path.match(/\/(?:p|tv|reels?)\/([\w-]{1,32})(?:\/embed)?\/?$/)?.[1]
  } else if (platform === 'twitter') {
    postId = path.match(/\/status(?:es)?\/(\d{1,20}(?:\/(?:video|photo)\/\d{1,3})?)\/?$/)?.[1]
  } else if (platform === 'tiktok') {
    postId = path.match(/\/(?:video|photo|embed)\/(\d{1,20})\/?$/)?.[1]
  }
  return { platform, postId }
}

export function logMediaAnswer({ media, results, issues }: InlinePayload & MediaDiagnostics, confirmed: boolean) {
  if (!media) return
  const type = results[0]?.type
  const limit = 10
  const omitted = Math.max(0, (issues?.length ?? 0) - limit)
  console.error(JSON.stringify({
    event: 'media_answer',
    time: new Date().toISOString(),
    platform: media.platform,
    postId: media.postId,
    result: type === 'article' ? 'link' : type,
    confirmed,
    issues: issues && omitted ? [...issues.slice(0, limit - 1), issues.at(-1)] : issues,
    omitted: omitted || undefined,
  }))
}
