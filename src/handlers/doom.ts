import type TelegramBot from 'node-telegram-bot-api'

export function createHandler(gameUrl?: string) {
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
    matches: (query: string) => query.trim() === '/doom',

    handle: async (_query: string, id: string, bot: TelegramBot) => {
      await bot.answerInlineQuery(id, [], {
        cache_time: 0,
        button: { text: 'Play Zero Signal', web_app: { url: url.href } },
      })
    },
  }
}
