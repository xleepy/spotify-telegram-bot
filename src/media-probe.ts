import { withTimeout } from './timeout.js'

const MEDIA_HOSTS = [
  'twimg.com',
  'cdninstagram.com',
  'fbcdn.net',
  'tikwm.com',
  'tiktok.com',
  'tiktokv.com',
  'tiktokcdn.com',
  'tiktokcdn-us.com',
  'tiktokcdn-eu.com',
  'tiktokcdn-in.com',
  'muscdn.com',
  'byteoversea.com',
]
const MP4_PREFIX_BYTES = 32
export const MAX_VIDEO_BYTES = 20 * 1024 * 1024
const MAX_REDIRECTS = 3
const PROBE_TIMEOUT_MS = 1_500
const TOTAL_TIMEOUT_MS = 3_500

type MediaType = 'video/mp4' | 'image/jpeg'

function isMediaUrl(url: URL) {
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return false
  return MEDIA_HOSTS.some(host => url.hostname === host || url.hostname.endsWith(`.${host}`))
}

function matchesHeaders(response: Response, type: MediaType) {
  const { status, headers } = response
  if (status !== 200 && status !== 206) return false
  if (headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== type) return false

  let size = headers.get('content-length')
  if (status === 206) {
    const range = headers.get('content-range')?.match(/^bytes 0-\d+\/(\d+|\*)$/i)
    if (!range) return false
    size = range[1]
  }

  if (!size || size === '*') return true
  if (type === 'image/jpeg') return Number(size) <= 5 * 1024 * 1024
  return Number(size) >= MP4_PREFIX_BYTES && Number(size) <= MAX_VIDEO_BYTES
}

async function matchesFile(response: Response, type: MediaType, bytes: number) {
  if (!matchesHeaders(response, type) || !response.body) return false

  const reader = response.body.getReader()
  const prefix = Buffer.alloc(bytes)
  try {
    let offset = 0
    while (offset < bytes) {
      const { done, value } = await reader.read()
      if (done) return false
      const chunk = value.subarray(0, bytes - offset)
      prefix.set(chunk, offset)
      offset += chunk.length
    }
  } finally {
    reader.releaseLock()
  }

  if (type === 'image/jpeg') return prefix.readUIntBE(0, 3) === 0xffd8ff
  return /^ftyp(?:iso[m2-9]|mp4[12]|avc1|hvc1)$/.test(prefix.toString('latin1', 4, 12))
}

async function probe(input: string, type: MediaType, budget: AbortSignal) {
  const signal = withTimeout(PROBE_TIMEOUT_MS, budget)
  const bytes = type === 'image/jpeg' ? 3 : MP4_PREFIX_BYTES
  try {
    let url = new URL(input)
    for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects++) {
      if (!isMediaUrl(url) || signal.aborted) return false
      const response = await fetch(url, {
        redirect: 'manual',
        headers: { Range: `bytes=0-${bytes - 1}` },
        signal,
      })
      try {
        const location = response.headers.get('location')
        if ([301, 302, 303, 307, 308].includes(response.status) && location) {
          url = new URL(location, url)
          continue
        }
        return await matchesFile(response, type, bytes)
      } finally {
        await response.body?.cancel()
      }
    }
  } catch {
    return false
  }
  return false
}

export async function findAvailableVideo(
  candidates: readonly string[],
  thumbnail: string,
  signal?: AbortSignal,
  onAttempt?: (url: string) => void,
): Promise<string | undefined> {
  signal?.throwIfAborted()
  if (!thumbnail || !candidates.length) return undefined

  const budget = withTimeout(TOTAL_TIMEOUT_MS, signal)
  const hasCover = await probe(thumbnail, 'image/jpeg', budget)
  signal?.throwIfAborted()
  if (!hasCover) return undefined

  for (const candidate of new Set(candidates)) {
    if (budget.aborted) break
    onAttempt?.(candidate)
    const available = await probe(candidate, 'video/mp4', budget)
    signal?.throwIfAborted()
    if (available) return candidate
  }
  return undefined
}

export async function isAvailablePhoto(url: string, signal?: AbortSignal) {
  const available = await probe(url, 'image/jpeg', withTimeout(PROBE_TIMEOUT_MS, signal))
  signal?.throwIfAborted()
  return available
}
