import ytdlp from 'yt-dlp-exec'
import { parseMediaUrl, type MediaPlatform } from './urls.js'

export type MediaInfo = Awaited<ReturnType<typeof ytdlp>> & { _type?: string }

// The wrapper accepts an argv array at runtime, but its declaration only accepts a URL string.
const runYtDlp = ytdlp as (
  args: string | string[],
  flags?: Parameters<typeof ytdlp>[1],
  options?: Parameters<typeof ytdlp>[2],
) => Promise<MediaInfo>

async function resolveInstagramShare(url: URL): Promise<URL> {
  const response = await fetch(url, {
    redirect: 'manual',
    signal: AbortSignal.timeout(4_000),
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

export async function extractMedia(platform: MediaPlatform, url: URL): Promise<MediaInfo> {
  const validatedUrl = parseMediaUrl(platform, url.href)
  if (!validatedUrl) throw new Error('Unsupported media URL')
  const sourceUrl = platform === 'instagram' && validatedUrl.pathname.startsWith('/share/')
    ? await resolveInstagramShare(validatedUrl)
    : validatedUrl

  const args = [
    '--ignore-config', '--no-cookies', '--no-cookies-from-browser', '--no-plugin-dirs',
    '--no-update', '--dump-single-json', '--no-warnings',
    '--use-extractors', platform === 'tiktok' ? 'tiktok,vm.tiktok' : platform,
  ]
  if (platform !== 'tiktok') {
    args.push('--format', 'best[ext=mp4]/bestvideo[ext=mp4]+bestaudio/best')
  }
  if (platform === 'instagram') args.push('--impersonate', 'chrome', '--force-ipv4')

  return runYtDlp([...args, '--', sourceUrl.href], undefined, { timeout: 15_000 })
}
