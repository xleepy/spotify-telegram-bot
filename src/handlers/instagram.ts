import { randomUUID } from 'node:crypto'
import type { InlineQueryResultPhoto } from 'node-telegram-bot-api'
import { extractMedia } from '../media.js'
import { photoFailure } from '../media-probe.js'
import { createLinkAnswer, createPostAnswer, mediaTitle } from '../results.js'
import { createPostCaption, pickUsername } from '../utils.js'

export async function resolveInstagram(url: URL, signal?: AbortSignal, expiresAt?: number) {
  const { info, sourceUrl } = await extractMedia('instagram', url, signal)
  const isImagePost = info._type !== 'playlist' && /\/p\//.test(sourceUrl.pathname) &&
    Array.isArray(info.formats) && info.formats.length === 0 && !info.duration && !info.url
  if (!isImagePost) return createPostAnswer('instagram', info, url, { signal, expiresAt })

  const photo = info.thumbnail
  const failure = await photoFailure(photo, signal)
  if (failure) return createLinkAnswer('This post has no video.', url.href, [failure])

  const title = mediaTitle(info.description, 'Instagram Photo')
  const result: InlineQueryResultPhoto = {
    type: 'photo',
    id: randomUUID(),
    photo_url: photo,
    thumbnail_url: photo,
    title,
    ...createPostCaption(title, url.href, pickUsername(info.channel, info.uploader_id)),
  }
  return { results: [result] }
}
