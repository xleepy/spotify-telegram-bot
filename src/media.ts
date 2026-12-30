import ytdlp from 'yt-dlp-exec'
import { withTimeout } from './timeout.js'
import { parseMediaUrl, type MediaPlatform } from './urls.js'

export class NoVideoError extends Error {}

export function extractorStatus(error: unknown) {
  if (!(error instanceof Error) || !('stderr' in error) || typeof error.stderr !== 'string') return
  if (/HTTP Error 429\b/.test(error.stderr)) return 429
  const code = error.stderr.match(/\bHTTP Error ([45]\d{2})\b/)?.[1]
  if (code) return Number(code)
}

export type MediaInfo = Awaited<ReturnType<typeof ytdlp>> & {
  _type?: string
  entries?: MediaInfo[]
}

export const MAX_RESULTS = 50

// The wrapper accepts an argv array at runtime, but its declaration only accepts a URL string.
const runYtDlp = ytdlp as (
  args: string | string[],
  flags?: Parameters<typeof ytdlp>[1],
  options?: Parameters<typeof ytdlp>[2] & { signal?: AbortSignal },
) => Promise<MediaInfo>

async function resolveInstagramShare(url: URL, signal?: AbortSignal): Promise<URL> {
  const response = await fetch(url, {
    redirect: 'manual',
    signal: withTimeout(4_000, signal),
  })
  const location = response.headers.get('location')
  await response.body?.cancel()

  if (response.status < 300 || response.status >= 400 || !location) {
    throw new Error('Instagram share link did not redirect')
  }
  const target = parseMediaUrl('instagram', new URL(location, url).href)
  if (!target || target.pathname.startsWith('/share/')) {
    throw new Error('Unsupported Instagram share target')
  }
  return target
}

export async function extractMedia(platform: MediaPlatform, url: URL, signal?: AbortSignal) {
  signal?.throwIfAborted()
  const validatedUrl = parseMediaUrl(platform, url.href)
  if (!validatedUrl) throw new Error('Unsupported media URL')
  const sourceUrl = platform === 'instagram' && validatedUrl.pathname.startsWith('/share/')
    ? await resolveInstagramShare(validatedUrl, signal)
    : validatedUrl

  const args = [
    '--ignore-config', '--no-cookies', '--no-cookies-from-browser', '--no-plugin-dirs',
    '--no-update', '--dump-single-json', '--no-warnings',
    '--use-extractors', platform === 'tiktok' ? 'tiktok,vm.tiktok' : platform,
    '--playlist-end', String(MAX_RESULTS),
  ]
  if (platform !== 'tiktok') {
    args.push('--ignore-no-formats-error', '--format', 'best[ext=mp4]/bestvideo[ext=mp4]+bestaudio/best')
  }
  if (platform === 'instagram') {
    args.push('--impersonate', 'chrome', '--force-ipv4')
  }

  signal?.throwIfAborted()
  const info = await runYtDlp([...args, '--', sourceUrl.href], undefined, {
    timeout: 15_000,
    signal,
  }).catch((error: unknown) => {
    if (error instanceof Error && 'stderr' in error && typeof error.stderr === 'string') {
      if (extractorStatus(error) === 429) {
        throw Object.assign(new Error('Extractor rate limit'), { status: 429 })
      }
      if (/No video could be found|There is no video in this post/.test(error.stderr)) {
        throw new NoVideoError()
      }
    }
    throw error
  })
  if (!info || typeof info !== 'object') throw new Error('Invalid extractor response')
  return { info, sourceUrl }
}
