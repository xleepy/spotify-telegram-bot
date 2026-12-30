import { getTwitterAttachment, twitterAttachment } from '../api/twitter.js'
import { extractMedia } from '../media.js'
import { findAvailableVideo } from '../media-probe.js'
import { createLinkAnswer, createPostAnswer, createVideoAnswer, mediaTitle } from '../results.js'

export async function resolveTwitter(url: URL, signal?: AbortSignal, expiresAt?: number) {
  const attachment = twitterAttachment(url)
  if (!attachment) {
    const { info } = await extractMedia('twitter', url, signal)
    return createPostAnswer('twitter', info, url, { signal, expiresAt })
  }

  const media = await getTwitterAttachment(attachment, signal)
  const unavailable = 'The requested video is unavailable.'
  if (!media) {
    return createLinkAnswer(unavailable, url.href, [{ stage: 'source', reason: 'attachmentUnavailable' }])
  }
  const selection = await findAvailableVideo(media.candidates, media.thumbnail, signal)
  if ('issues' in selection) return createLinkAnswer(unavailable, url.href, selection.issues)
  return createVideoAnswer({
    video: selection.video,
    thumbnail: media.thumbnail,
    url: url.href,
    title: mediaTitle(media.title, 'Twitter Video'),
    username: media.username,
  })
}
