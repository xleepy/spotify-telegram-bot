import { randomUUID } from 'node:crypto'
import type { InlineQueryResultArticle, InlineQueryResultVideo } from 'node-telegram-bot-api'
import type { MediaInfo } from './media.js'
import { parseMediaUrl, type MediaPlatform } from './urls.js'
import {
  createPostCaption,
  extractFirstHttpUrl,
  extractUsernameFromUrl,
  getBestVideoUrl,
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

export function createMediaResult(
  platform: MediaPlatform,
  info: MediaInfo,
  url: URL,
): InlineQueryResultArticle | InlineQueryResultVideo {
  const defaultTitle = { instagram: 'Instagram Video', twitter: 'Twitter Video', tiktok: 'TikTok Video' }
  const title = mediaTitle(info.title, defaultTitle[platform])
  const postUrl = platform === 'tiktok' ? url.href : parseMediaUrl(platform, info.webpage_url || '')?.href ?? url.href
  const username = extractUsernameFromUrl(postUrl) ?? pickUsername(info.uploader_id, info.channel_id)
  const video = getBestVideoUrl(info, { allowSilent: platform === 'instagram' })
  const thumbnail = extractFirstHttpUrl(info.thumbnail)

  if (video && thumbnail) {
    return createVideoResult({ title, url: postUrl, username, video, thumbnail })
  }

  const article = createMediaArticle(title, postUrl, username)
  if (platform === 'tiktok') {
    article.description = info.uploader || info.channel || defaultTitle.tiktok
    if (thumbnail) article.thumbnail_url = thumbnail
  }
  return article
}
