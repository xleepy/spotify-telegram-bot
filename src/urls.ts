const platforms = {
  twitter: {
    hosts: /^(?:(?:www|m|mobile)\.)?(?:x|twitter)\.com$/,
    path: /^\/(?:(?:i\/web|[\w]+)\/status|statuses)\/\d+(?:\/(?:video|photo)\/[1-9]\d*)?\/?$/,
  },
  instagram: {
    hosts: /^(?:www\.)?instagram\.com$/,
    path: /^\/(?:(?:[\w.]+\/)?(?:p|tv|reels?)\/[\w-]+(?:\/embed)?|share\/(?:p\/|reel\/)?[\w-]+)\/?$/,
  },
  tiktok: {
    hosts: /^(?:(?:www|m|vm|vt)\.)?tiktok\.com$/,
    path: /^\/(?:(?:@[\w.-]+\/(?:video|photo)|share\/video|embed(?:\/v2)?)\/\d+|t\/\w+)\/?$/,
  },
}

export type MediaPlatform = keyof typeof platforms
export type Source = {
  platform: MediaPlatform | 'spotify'
  url: URL
}

export function parseSource(input: string): Source | null {
  const text = input.trim()
  if (!/^https?:\/\//i.test(text) || /[\s\\\u0000-\u001f\u007f]/.test(text)) return null

  let url: URL
  try {
    url = new URL(text)
  } catch {
    return null
  }
  if (url.username || url.password || url.port) return null

  if (url.hostname === 'open.spotify.com') {
    const match = url.pathname.match(
      /^\/(?:intl-[a-z]{2}\/)?(?:embed\/)?(track|album|playlist)\/([A-Za-z0-9]{22})\/?$/,
    )
    if (!match) return null
    const [, type, id] = match
    return { platform: 'spotify', url: new URL(`https://open.spotify.com/${type}/${id}`) }
  }

  const platform = (Object.keys(platforms) as MediaPlatform[])
    .find(key => platforms[key].hosts.test(url.hostname))
  if (!platform) return null

  const shortTikTok = platform === 'tiktok' && /^(?:vm|vt)\./.test(url.hostname)
  if (!(shortTikTok ? /^\/\w+\/?$/ : platforms[platform].path).test(url.pathname)) return null

  url.protocol = 'https:'
  url.hash = ''
  if (platform === 'tiktok' && !shortTikTok) {
    url.hostname = 'www.tiktok.com'
    url.pathname = url.pathname.replace(/^\/embed\/v2\//, '/embed/')
  }
  return { platform, url }
}

export function parseMediaUrl(platform: MediaPlatform, input: string): URL | null {
  const source = parseSource(input)
  return source?.platform === platform ? source.url : null
}
