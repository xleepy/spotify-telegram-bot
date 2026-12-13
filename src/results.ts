import { randomUUID } from 'node:crypto'
import type { InlineQueryResultArticle, InlineQueryResultVideo } from 'node-telegram-bot-api'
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

export function createMediaArticle(
  title: string,
  url: string,
  username?: string,
): InlineQueryResultArticle {
  const { caption, caption_entities: entities } = createPostCaption(title, url, username)
  return {
    type: 'article',
    id: randomUUID(),
    title,
    input_message_content: { message_text: caption, entities },
  }
}

export function createVideoResult(post: {
  title: string
  url: string
  username?: string
  video: string
  thumbnail: string
}): InlineQueryResultVideo {
  return {
    type: 'video',
    id: randomUUID(),
    video_url: post.video,
    mime_type: 'video/mp4',
    thumbnail_url: post.thumbnail,
    title: post.title,
    ...createPostCaption(post.title, post.url, post.username),
  }
}

export function mediaTitle(value: unknown, fallback: string) {
  const title = typeof value === 'string' && value.trim() ? value.trim() : fallback
  return title.slice(0, 256).replace(/[\uD800-\uDBFF]$/, '')
}

export async function createMediaResult(
  platform: MediaPlatform,
  info: MediaInfo,
  url: URL,
  signal?: AbortSignal,
): Promise<InlineQueryResultArticle | InlineQueryResultVideo> {
  const defaultTitle = { instagram: 'Instagram Video', twitter: 'Twitter Video', tiktok: 'TikTok Video' }
  const title = mediaTitle(info.title, defaultTitle[platform])
  const postUrl = platform !== 'tiktok' && typeof info.webpage_url === 'string'
    ? parseMediaUrl(platform, info.webpage_url)?.href ?? url.href
    : url.href
  const username = extractUsernameFromUrl(postUrl) ?? pickUsername(info.uploader_id, info.channel_id)
  const candidates = getVideoCandidates(info, { allowSilent: platform === 'instagram' })
  const thumbnail = extractFirstHttpUrl(info.thumbnail)

  const video = await findAvailableVideo(candidates, thumbnail, signal)
  if (video) {
    return createVideoResult({ title, url: postUrl, username, video, thumbnail })
  }

  const article = createMediaArticle(title, url.href, username)
  if (platform === 'tiktok') {
    article.description = info.uploader || info.channel || defaultTitle.tiktok
    if (thumbnail && !candidates.length) article.thumbnail_url = thumbnail
  }
  return article
}

export async function createPostResults(
  platform: 'instagram' | 'twitter',
  info: MediaInfo,
  url: URL,
  { signal, expiresAt }: { signal?: AbortSignal, expiresAt?: number },
) {
  if (info._type !== 'playlist') {
    return [await createMediaResult(platform, info, url, signal)]
  }

  const entries = Array.isArray(info.entries) ? info.entries.slice(0, MAX_RESULTS) : []
  const videos: InlineQueryResultVideo[] = []
  // Stop probes before the scheduler replaces the entire response with a timeout.
  const remaining = expiresAt === undefined ? 8_000 : Math.floor(expiresAt - performance.now()) - 100
  if (remaining <= 0) throw new DOMException('Playlist timed out', 'TimeoutError')
  const budget = withTimeout(remaining, signal)
  const batchSize = 3
  for (let i = 0; i < entries.length && !budget.aborted; i += batchSize) {
    const batch = entries.slice(i, i + batchSize).filter(entry => entry && typeof entry === 'object')
    const results = await Promise.allSettled(batch.map(entry =>
      createMediaResult(platform, entry, url, budget),
    ))
    for (const result of results) {
      if (result.status === 'fulfilled' && 'video_url' in result.value) videos.push(result.value)
    }
  }

  signal?.throwIfAborted()
  if (videos.length) return videos
  budget.throwIfAborted()
  return [createMediaArticle('No available videos in this post.', url.href)]
}
