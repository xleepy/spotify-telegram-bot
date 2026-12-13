import { randomUUID } from 'node:crypto'
import { extractMedia } from '../media.js'
import { isAvailablePhoto } from '../media-probe.js'
import { createMediaArticle, createPostResults, mediaTitle } from '../results.js'
import { createPostCaption, pickUsername } from '../utils.js'

export async function resolveInstagram(url: URL, signal?: AbortSignal, expiresAt?: number) {
  const { info, sourceUrl } = await extractMedia('instagram', url, signal)
  const isImagePost = info._type !== 'playlist' && /\/p\//.test(sourceUrl.pathname) &&
    Array.isArray(info.formats) && info.formats.length === 0 && !info.duration && !info.url
  if (!isImagePost) return createPostResults('instagram', info, url, { signal, expiresAt })

  const photo = info.thumbnail
  if (!photo || !await isAvailablePhoto(photo, signal)) {
    return [createMediaArticle('This post has no video.', url.href)]
  }

  const title = mediaTitle(info.description, 'Instagram Photo')
  return [{
    type: 'photo',
    id: randomUUID(),
    photo_url: photo,
    thumbnail_url: photo,
    title,
    ...createPostCaption(title, url.href, pickUsername(info.channel, info.uploader_id)),
  }]
}
