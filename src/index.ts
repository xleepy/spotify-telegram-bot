import 'dotenv/config';
import TelegramBot from 'node-telegram-bot-api';
import spotifyInit from './api/spotify.js';
import { createHandler as createSpotifyHandler } from './handlers/spotify.js';
import { handler as twitterHandler } from './handlers/twitter.js';
import { handler as instagramHandler } from './handlers/instagram.js';
import { handler as tiktokHandler } from './handlers/tiktok.js';
import { createHandler as createDoomHandler } from './handlers/doom.js';
import { normalizeInlineQuery } from './utils.js'

(async () => {
  const spotifyClient = await spotifyInit();

  const tgApiToken = process.env.API_TOKEN;
  if (!tgApiToken) {
    throw new Error('API_TOKEN is missing');
  }
  const bot = new TelegramBot(tgApiToken, { polling: true });

  const handlers = [
    createSpotifyHandler(spotifyClient),
    twitterHandler,
    instagramHandler,
    tiktokHandler,
  ];
  const doomHandler = createDoomHandler(process.env.DOOM_GAME_URL)
  if (doomHandler) handlers.push(doomHandler)

  const pendingQueries = new Map<number, ReturnType<typeof setTimeout>>()

  bot.on('inline_query', ({ query, id, from }) => {
    const userId = from.id
    const pending = pendingQueries.get(userId)
    if (pending) {
      clearTimeout(pending)
    }

    const timeout = setTimeout(async () => {
      pendingQueries.delete(userId)
      try {
        const normalizedQuery = normalizeInlineQuery(query)
        const handler = handlers.find((h) => h.matches(normalizedQuery))
        if (handler) {
          await handler.handle(normalizedQuery, id, bot)
        }
      } catch {
        console.error('Inline query handler failed')
      }
    }, 500)
    pendingQueries.set(userId, timeout)
  })
})();
