import { withTimeout } from '../timeout.js'
import { pickUsername } from '../utils.js'

const TIKWM_ORIGIN = 'https://www.tikwm.com'

function resolveTikwmUrl(value: unknown): string | undefined {
  if (typeof value !== 'string' || !value.trim()) return
  try {
    const url = new URL(value, TIKWM_ORIGIN)
    if (url.protocol === 'https:') return url.href
  } catch {
    return undefined
  }
}

export async function getTikwmPost(url: URL, signal?: AbortSignal) {
  const apiUrl = new URL('/api/', TIKWM_ORIGIN)
  apiUrl.searchParams.set('url', url.href)
  const response = await fetch(apiUrl, { signal: withTimeout(3_000, signal) })
  if (!response.ok) {
    await response.body?.cancel()
    throw Object.assign(new Error('TikWM request failed'), { status: response.status })
  }

  const payload = await response.json()
  if (payload?.code !== 0 || !payload.data) return

  const { play, wmplay, hdplay, cover, title, author, images, music, size } = payload.data
  const gallery = Array.isArray(images) && images.length > 0
  const candidates = [hdplay, play, wmplay]
    .filter(value => value !== music)
    .map(resolveTikwmUrl)
    .filter(value => value !== undefined)
  return {
    gallery,
    candidates,
    size: typeof size === 'number' ? size : undefined,
    thumbnail: resolveTikwmUrl(cover),
    title: typeof title === 'string' && title.trim() ? title : author?.nickname,
    author: pickUsername(author?.unique_id, author?.uniqueId),
  }
}
