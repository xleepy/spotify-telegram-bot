import { extractMedia, selectsVideo } from '../media.js'
import { createMediaArticle, createPostResults } from '../results.js'

export async function resolveTwitter(url: URL, signal?: AbortSignal) {
  const info = await extractMedia('twitter', url, signal)
  if (selectsVideo(url) && info._type === 'playlist') {
    return [createMediaArticle('The requested video is unavailable.', url.href)]
  }
  return createPostResults('twitter', info, url, signal)
}
