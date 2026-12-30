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

interface ProbeFailure {
  reason: 'http' | 'contentType' | 'contentRange' | 'invalidSize' | 'tooLarge' | 'truncated'
    | 'signature' | 'invalidUrl' | 'redirectLimit' | 'timeout' | 'network'
  status?: number
  bytes?: number
}

export type ProbeIssue =
  | (ProbeFailure & { stage: 'thumbnail' | 'video' | 'photo' })
  | { stage: 'selection', reason: 'missingThumbnail' | 'noCandidates' | 'budgetExpired' }

function isMediaUrl(url: URL) {
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return false
  return MEDIA_HOSTS.some(host => url.hostname === host || url.hostname.endsWith(`.${host}`))
}

function headerFailure(response: Response, type: MediaType): ProbeFailure | undefined {
  const { status, headers } = response
  if (status !== 200 && status !== 206) return { reason: 'http', status }
  if (headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== type) return { reason: 'contentType' }

  let size = headers.get('content-length')
  if (status === 206) {
    const range = headers.get('content-range')?.match(/^bytes 0-\d+\/(\d+|\*)$/i)
    if (!range) return { reason: 'contentRange' }
    size = range[1]
  }

  if (!size || size === '*') return
  const bytes = Number(size)
  if (!Number.isFinite(bytes)) return { reason: 'invalidSize' }
  const limit = type === 'image/jpeg' ? 5 * 1024 * 1024 : MAX_VIDEO_BYTES
  if (bytes > limit) return { reason: 'tooLarge', bytes }
  if (type === 'video/mp4' && bytes < MP4_PREFIX_BYTES) return { reason: 'truncated', bytes }
}

async function fileFailure(response: Response, type: MediaType, bytes: number): Promise<ProbeFailure | undefined> {
  const failure = headerFailure(response, type)
  if (failure) return failure
  if (!response.body) return { reason: 'truncated', bytes: 0 }

  const reader = response.body.getReader()
  const prefix = Buffer.alloc(bytes)
  try {
    let offset = 0
    while (offset < bytes) {
      const { done, value } = await reader.read()
      if (done) return { reason: 'truncated', bytes: offset }
      const chunk = value.subarray(0, bytes - offset)
      prefix.set(chunk, offset)
      offset += chunk.length
    }
  } finally {
    reader.releaseLock()
  }

  const valid = type === 'image/jpeg'
    ? prefix.readUIntBE(0, 3) === 0xffd8ff
    : /^ftyp(?:iso[m2-9]|mp4[12]|avc1|hvc1)$/.test(prefix.toString('latin1', 4, 12))
  if (!valid) return { reason: 'signature' }
}

async function probe(input: string, type: MediaType, budget: AbortSignal): Promise<ProbeFailure | undefined> {
  const signal = withTimeout(PROBE_TIMEOUT_MS, budget)
  const bytes = type === 'image/jpeg' ? 3 : MP4_PREFIX_BYTES
  try {
    let url = new URL(input)
    for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects++) {
      if (!isMediaUrl(url)) return { reason: 'invalidUrl' }
      if (signal.aborted) return { reason: 'timeout' }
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
        return await fileFailure(response, type, bytes)
      } finally {
        await response.body?.cancel()
      }
    }
  } catch (error) {
    if (signal.aborted || (error instanceof Error && error.name === 'TimeoutError')) return { reason: 'timeout' }
    if (error instanceof TypeError && 'code' in error && error.code === 'ERR_INVALID_URL') return { reason: 'invalidUrl' }
    return { reason: 'network' }
  }
  return { reason: 'redirectLimit' }
}

export async function findAvailableVideo(
  candidates: readonly string[],
  thumbnail: string,
  signal?: AbortSignal,
  onAttempt?: (url: string) => void,
): Promise<{ video: string } | { issues: ProbeIssue[] }> {
  signal?.throwIfAborted()
  if (!candidates.length) return { issues: [{ stage: 'selection', reason: 'noCandidates' }] }
  if (!thumbnail) return { issues: [{ stage: 'selection', reason: 'missingThumbnail' }] }

  const budget = withTimeout(TOTAL_TIMEOUT_MS, signal)
  const coverFailure = await probe(thumbnail, 'image/jpeg', budget)
  signal?.throwIfAborted()
  if (coverFailure) return { issues: [{ stage: 'thumbnail', ...coverFailure }] }

  const issues: ProbeIssue[] = []
  for (const candidate of new Set(candidates)) {
    if (budget.aborted) {
      issues.push({ stage: 'selection', reason: 'budgetExpired' })
      break
    }
    onAttempt?.(candidate)
    const failure = await probe(candidate, 'video/mp4', budget)
    signal?.throwIfAborted()
    if (!failure) return { video: candidate }
    issues.push({ stage: 'video', ...failure })
  }
  return { issues }
}

export async function photoFailure(url: string, signal?: AbortSignal): Promise<ProbeIssue | undefined> {
  if (!url) return { stage: 'selection', reason: 'missingThumbnail' }
  const failure = await probe(url, 'image/jpeg', withTimeout(PROBE_TIMEOUT_MS, signal))
  signal?.throwIfAborted()
  if (failure) return { stage: 'photo', ...failure }
}
