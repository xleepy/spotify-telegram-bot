export function createGameAnswer(gameUrl?: string) {
  const value = gameUrl?.trim()
  if (!value) return undefined

  let url: URL
  try {
    url = new URL(value)
    if (url.protocol !== 'https:' || url.username || url.password) {
      throw new Error('Invalid game URL')
    }
  } catch {
    console.error('DOOM_GAME_URL must be an HTTPS URL without credentials')
    return undefined
  }

  return {
    results: [],
    options: {
      cache_time: 0,
      button: { text: 'Play Zero Signal', web_app: { url: url.href } },
    },
  }
}
