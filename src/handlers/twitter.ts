import { getTwitterAttachment, twitterAttachment } from '../api/twitter.js'
import { extractMedia } from '../media.js'
import { findAvailableVideo } from '../media-probe.js'
import { createMediaArticle, createPostResults, createVideoResult, mediaTitle } from '../results.js'

export async function resolveTwitter(url: URL, signal?: AbortSignal, expiresAt?: number) {
  const attachment = twitterAttachment(url)
  if (!attachment) {
    const { info } = await extractMedia('twitter', url, signal)
    return createPostResults('twitter', info, url, { signal, expiresAt })
  }

  const media = await getTwitterAttachment(attachment, signal)
  const video = media && await findAvailableVideo(media.candidates, media.thumbnail, signal)
  if (!media || !video) {
    return [createMediaArticle('The requested video is unavailable.', url.href)]
  }
  return [createVideoResult({
    video,
    thumbnail: media.thumbnail,
    url: url.href,
    title: mediaTitle(media.title, 'Twitter Video'),
    username: media.username,
  })]
}
