import { randomUUID } from 'node:crypto'
import type { InlineQueryResultArticle, InlineQueryResultVideo } from 'node-telegram-bot-api'
import { findAvailableVideo } from './media-probe.js'
import type { MediaInfo } from './media.js'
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
