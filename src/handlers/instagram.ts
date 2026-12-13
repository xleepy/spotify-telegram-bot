import { extractMedia } from '../media.js'
import { createMediaArticle, createMediaResult } from '../results.js'

export async function resolveInstagram(url: URL, signal?: AbortSignal) {
  const info = await extractMedia('instagram', url, signal)
  if (info._type === 'playlist') {
    return createMediaArticle('Cannot fetch carousels — only single videos are supported.', url.href)
  }
  return createMediaResult('instagram', info, url, signal)
}
