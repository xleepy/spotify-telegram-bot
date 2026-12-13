const REQUEST_TIMEOUT_MS = 4_000

let token: Promise<string> | undefined

class SpotifyHttpError extends Error {
  constructor(readonly status: number) {
    super(`Spotify returned HTTP ${status}`)
  }
}

async function requestJson(url: string, options: RequestInit) {
  const response = await fetch(url, {
    ...options,
    signal: options.signal ?? AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  })
  if (!response.ok) {
    await response.body?.cancel()
    throw new SpotifyHttpError(response.status)
  }
  return response.json()
}

async function authenticateSpotify(): Promise<string> {
  const { CLIENT_ID, CLIENT_SECRET } = process.env
  if (!CLIENT_ID || !CLIENT_SECRET) {
    throw new Error('Spotify client credentials are missing')
  }

  const response = await requestJson('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
      Authorization: `Basic ${Buffer.from(`${CLIENT_ID}:${CLIENT_SECRET}`).toString('base64')}`,
    },
    body: 'grant_type=client_credentials',
  })
  const accessToken = response?.access_token
  if (
    typeof accessToken !== 'string' ||
    accessToken !== accessToken.trim() ||
    !/^[A-Za-z0-9._~+/-]+=*$/.test(accessToken)
  ) {
    throw new Error('Spotify authentication returned an invalid access token')
  }
  return accessToken
}

function getToken() {
  token ??= authenticateSpotify().catch(error => {
    token = undefined
    throw error
  })
  return token
}

interface SpotifyImage {
  url: string
  width?: number
  height?: number
}

interface WebApiItem {
  name: string
  artists?: { name: string }[]
  album?: { images: SpotifyImage[] }
  images?: SpotifyImage[]
}

async function getWebApiItem(path: string, signal?: AbortSignal): Promise<WebApiItem> {
  const request = (accessToken: string) => requestJson(`https://api.spotify.com/v1${path}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
    signal,
  })

  const currentToken = getToken()
  const accessToken = await currentToken
  try {
    return await request(accessToken)
  } catch (error) {
    if (!(error instanceof SpotifyHttpError) || error.status !== 401) throw error
    if (token === currentToken) token = undefined
    return request(await getToken())
  }
}

export async function getSpotifyMetadata(url: URL, signal?: AbortSignal) {
  const [, type, id] = url.pathname.split('/')
  const item = await getWebApiItem(`/${type}s/${id}`, signal)
  return {
    name: item.name,
    artists: item.artists?.map(artist => artist.name) ?? [],
    image: (item.album?.images ?? item.images)?.[0],
  }
}
