import { extractMedia } from '../media.js'
import { createMediaResult } from '../results.js'

export async function resolveTwitter(url: URL, signal?: AbortSignal) {
  const info = await extractMedia('twitter', url, signal)
  return createMediaResult('twitter', info, url, signal)
}
