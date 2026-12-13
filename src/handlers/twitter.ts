import { extractMedia } from '../media.js'
import { createMediaResult } from '../results.js'

export async function resolveTwitter(url: URL) {
  const info = await extractMedia('twitter', url)
  return createMediaResult('twitter', info, url)
}
