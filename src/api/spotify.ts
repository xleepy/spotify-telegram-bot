import { withTimeout } from '../timeout.js'

const REQUEST_TIMEOUT_MS = 4_000

type SpotifyFailure = 'SpotifyHttpError' | 'SpotifyDataError' | 'SpotifyNetworkError' | 'SpotifyAuthError'

class SpotifyError extends Error {
  constructor(
    readonly name: SpotifyFailure,
    readonly status?: number,
    readonly retryAfter?: number,
  ) {
    super(status ? `Spotify returned HTTP ${status}` : name)
  }
}

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new SpotifyError('SpotifyDataError')
  }
  return value as Record<string, unknown>
}

function nameOf(value: unknown): string {
  if (typeof value !== 'string' || !value.trim()) throw new SpotifyError('SpotifyDataError')
  return value
}

async function requestJson(url: string, options: RequestInit) {
  const signal = withTimeout(REQUEST_TIMEOUT_MS, options.signal)
  signal.throwIfAborted()
  try {
    const response = await fetch(url, { ...options, signal })
    if (!response.ok) {
      const retry = response.headers.get('retry-after')
      const seconds = retry && /^\d+$/.test(retry) ? Number(retry) : undefined
      await response.body?.cancel()
      throw new SpotifyError('SpotifyHttpError', response.status, seconds)
    }
    return object(await response.json())
  } catch (error) {
    signal.throwIfAborted()
    if (error instanceof SyntaxError) throw new SpotifyError('SpotifyDataError')
    if (error instanceof TypeError) throw new SpotifyError('SpotifyNetworkError')
    throw error
  }
}

async function authenticateSpotify(shutdown?: AbortSignal): Promise<string> {
  const { CLIENT_ID, CLIENT_SECRET } = process.env
  if (!CLIENT_ID || !CLIENT_SECRET) throw new SpotifyError('SpotifyAuthError')

  const response = await requestJson('https://accounts.spotify.com/api/token', {
    method: 'POST',
    signal: shutdown,
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
      Authorization: `Basic ${Buffer.from(`${CLIENT_ID}:${CLIENT_SECRET}`).toString('base64')}`,
    },
    body: 'grant_type=client_credentials',
  })
  const accessToken = response.access_token
  if (
    typeof accessToken !== 'string' ||
    accessToken !== accessToken.trim() ||
    !/^[A-Za-z0-9._~+/-]+=*$/.test(accessToken)
  ) {
    throw new SpotifyError('SpotifyDataError')
  }
  return accessToken
}

function dimension(value: unknown) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : undefined
}

function readImage(value: unknown) {
  if (!value) return undefined
  const image = object(value)
  if (typeof image.url !== 'string') return undefined
  try {
    const url = new URL(image.url)
    if (url.protocol !== 'https:' || url.username || url.password) return undefined
    return { url: url.href, width: dimension(image.width), height: dimension(image.height) }
  } catch {
    return undefined
  }
}

async function getPlaylistEmbed(url: URL, signal?: AbortSignal) {
  const request = new URL('https://open.spotify.com/oembed')
  request.searchParams.set('url', url.href)

  try {
    const data = await requestJson(request.href, { signal })
    return {
      name: nameOf(data.title),
      artists: [],
      image: readImage({
        url: data.thumbnail_url,
        width: data.thumbnail_width,
        height: data.thumbnail_height,
      }),
    }
  } catch (error) {
    signal?.throwIfAborted()
    if (error instanceof DOMException && error.name === 'TimeoutError') return undefined
    if (error instanceof SpotifyError && (
      error.name === 'SpotifyNetworkError' || error.name === 'SpotifyDataError' ||
      error.status === 404 || (error.status ?? 0) >= 500
    )) return undefined
    throw error
  }
}

export function createSpotifyClient(shutdown?: AbortSignal) {
  let token: Promise<string> | undefined

  function getToken() {
    token ??= authenticateSpotify(shutdown).catch(error => {
      token = undefined
      throw error
    })
    return token
  }

  async function getWebApiItem(path: string, signal?: AbortSignal) {
    const request = (accessToken: string) => requestJson(`https://api.spotify.com/v1${path}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal,
    })

    signal?.throwIfAborted()
    const currentToken = getToken()
    const accessToken = await currentToken
    try {
      return await request(accessToken)
    } catch (error) {
      if (!(error instanceof SpotifyError) || error.status !== 401) throw error
      if (token === currentToken) token = undefined
      return request(await getToken())
    }
  }

  return async function getSpotifyMetadata(url: URL, signal?: AbortSignal) {
    const [, type, id] = url.pathname.split('/')
    if (type === 'playlist') {
      const embed = await getPlaylistEmbed(url, signal)
      if (embed) return embed
    }

    const path = type === 'playlist' ? `/playlists/${id}?fields=name,images` : `/${type}s/${id}`
    const item = await getWebApiItem(path, signal)
    const artists = type === 'playlist' ? [] : item.artists
    if (!Array.isArray(artists)) throw new SpotifyError('SpotifyDataError')
    const images = type === 'track' ? object(item.album).images : item.images
    return {
      name: nameOf(item.name),
      artists: artists.map(artist => nameOf(object(artist).name)),
      image: Array.isArray(images) ? readImage(images[0]) : undefined,
    }
  }
}
