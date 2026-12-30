import { randomUUID } from 'node:crypto'
import type { InlineQueryResultArticle, InlineQueryResultVideo } from 'node-telegram-bot-api'
import type { MediaIssue } from './media-log.js'
import { findAvailableVideo } from './media-probe.js'
import { MAX_RESULTS, type MediaInfo } from './media.js'
import { withTimeout } from './timeout.js'
import { parseMediaUrl, type MediaPlatform } from './urls.js'
import {
  createPostCaption,
  extractFirstHttpUrl,
  extractUsernameFromUrl,
  getVideoCandidates,
  pickUsername,
} from './utils.js'

export function createLinkAnswer(
  title: string,
  url: string,
  issues: MediaIssue[],
  username?: string,
) {
  const { caption, caption_entities: entities } = createPostCaption(title, url, username)
  const article: InlineQueryResultArticle = {
    type: 'article',
    id: randomUUID(),
    title,
    input_message_content: { message_text: caption, entities },
  }
  return { results: [article], options: { cache_time: 0 }, issues }
}

export function createVideoAnswer(post: {
  title: string
  url: string
  username?: string
  video: string
  thumbnail: string
}) {
  const video: InlineQueryResultVideo = {
    type: 'video',
    id: randomUUID(),
    video_url: post.video,
    mime_type: 'video/mp4',
    thumbnail_url: post.thumbnail,
    title: post.title,
    ...createPostCaption(post.title, post.url, post.username),
  }
  return { results: [video] }
}

export function mediaTitle(value: unknown, fallback: string) {
  const title = typeof value === 'string' && value.trim() ? value.trim() : fallback
  return title.slice(0, 256).replace(/[\uD800-\uDBFF]$/, '')
}

export async function createMediaAnswer(
  platform: MediaPlatform,
  info: MediaInfo,
  url: URL,
  signal?: AbortSignal,
) {
  const defaultTitle = { instagram: 'Instagram Video', twitter: 'Twitter Video', tiktok: 'TikTok Video' }
  const title = mediaTitle(info.title, defaultTitle[platform])
  const postUrl = platform !== 'tiktok' && typeof info.webpage_url === 'string'
    ? parseMediaUrl(platform, info.webpage_url)?.href ?? url.href
    : url.href
  const username = extractUsernameFromUrl(postUrl) ?? pickUsername(info.uploader_id, info.channel_id)
  const candidates = getVideoCandidates(info, { allowSilent: platform === 'instagram' })
  const thumbnail = extractFirstHttpUrl(info.thumbnail)

  const selection = await findAvailableVideo(candidates, thumbnail, signal)
  if ('video' in selection) {
    return createVideoAnswer({ title, url: postUrl, username, video: selection.video, thumbnail })
  }

  const answer = createLinkAnswer(title, url.href, selection.issues, username)
  if (platform === 'tiktok') {
    const [article] = answer.results
    article.description = info.uploader || info.channel || defaultTitle.tiktok
    if (thumbnail && !candidates.length) article.thumbnail_url = thumbnail
  }
  return answer
}

export async function createPostAnswer(
  platform: 'instagram' | 'twitter',
  info: MediaInfo,
  url: URL,
  { signal, expiresAt }: { signal?: AbortSignal, expiresAt?: number },
) {
  if (info._type !== 'playlist') {
    return createMediaAnswer(platform, info, url, signal)
  }

  const entries = Array.isArray(info.entries) ? info.entries.slice(0, MAX_RESULTS) : []
  const videos: InlineQueryResultVideo[] = []
  const issues: MediaIssue[] = []
  // Stop probes before the scheduler replaces the entire response with a timeout.
  const remaining = expiresAt === undefined ? 8_000 : Math.floor(expiresAt - performance.now()) - 100
  if (remaining <= 0) throw new DOMException('Playlist timed out', 'TimeoutError')
  const budget = withTimeout(remaining, signal)
  const batchSize = 3
  for (let i = 0; i < entries.length && !budget.aborted; i += batchSize) {
    const batch = entries.slice(i, i + batchSize).filter(entry => entry && typeof entry === 'object')
    const results = await Promise.allSettled(batch.map(entry =>
      createMediaAnswer(platform, entry, url, budget),
    ))
    for (const result of results) {
      if (result.status === 'rejected') {
        issues.push({ stage: 'playlist', reason: 'entryFailed' })
      } else if ('issues' in result.value) {
        for (const issue of result.value.issues) issues.push(issue)
      } else {
        videos.push(result.value.results[0])
      }
    }
  }

  signal?.throwIfAborted()
  if (videos.length) return { results: videos }
  budget.throwIfAborted()
  issues.push({ stage: 'playlist', reason: 'noAvailableVideos' })
  return createLinkAnswer('No available videos in this post.', url.href, issues)
}
