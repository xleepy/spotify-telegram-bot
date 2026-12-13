import { pickUsername } from '../utils.js'

const TIKWM_ORIGIN = 'https://www.tikwm.com'
const TIKWM_TIMEOUT_MS = 5_000

interface TikwmResponse {
  code?: number
  data?: {
    play?: string
    wmplay?: string
    hdplay?: string
    cover?: string
    title?: string
    author?: { unique_id?: string, uniqueId?: string, nickname?: string }
  }
}

function resolveTikwmUrl(value?: string): string | undefined {
  if (typeof value !== 'string' || !value.trim()) {
    return undefined
  }

  try {
    const url = new URL(value, TIKWM_ORIGIN)
    if (url.protocol === 'http:' || url.protocol === 'https:') {
      return url.href
    }
  } catch {
    return undefined
  }
}

export async function getTikwmPost(url: URL) {
  const apiUrl = new URL('/api/', TIKWM_ORIGIN)
  apiUrl.searchParams.set('url', url.href)
  const response = await fetch(apiUrl, {
    signal: AbortSignal.timeout(TIKWM_TIMEOUT_MS),
  })
  if (!response.ok) {
    await response.body?.cancel()
    throw Object.assign(new Error('TikWM request failed'), { status: response.status })
  }

  const payload: TikwmResponse | null = await response.json()
  if (payload?.code !== 0 || !payload.data) return

  const { play, wmplay, hdplay, cover, title, author } = payload.data
  const video = resolveTikwmUrl(hdplay) ?? resolveTikwmUrl(play) ?? resolveTikwmUrl(wmplay)
  const thumbnail = resolveTikwmUrl(cover)
  if (!video || !thumbnail) return
  return {
    video,
    thumbnail,
    title: typeof title === 'string' && title.trim() ? title : author?.nickname,
    author: pickUsername(author?.unique_id, author?.uniqueId),
  }
}
