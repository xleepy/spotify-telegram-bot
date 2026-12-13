import { logFailure } from '../failures.js'
import { extractMedia } from '../media.js'
import { createMediaArticle, createMediaResult } from '../results.js'

export async function resolveInstagram(url: URL) {
  const info = await extractMedia('instagram', url).catch(error => logFailure('instagram', error))
  if (!info) return createMediaArticle('Cannot fetch this Instagram post.', url.href)
  if (info._type === 'playlist') {
    return createMediaArticle('Cannot fetch carousels — only single videos are supported.', url.href)
  }
  return createMediaResult('instagram', info, url)
}
