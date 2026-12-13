import 'dotenv/config'
import TelegramBot from 'node-telegram-bot-api'
import { logFailure } from './failures.js'
import { createInlineResolver } from './inline-query.js'

const token = process.env.API_TOKEN
if (!token) throw new Error('API_TOKEN is missing')

const bot = new TelegramBot(token, { polling: true })
const resolve = createInlineResolver(process.env.DOOM_GAME_URL)
const pendingQueries = new Map<number, ReturnType<typeof setTimeout>>()

bot.on('inline_query', ({ query, id, from }) => {
  clearTimeout(pendingQueries.get(from.id))
  const timeout = setTimeout(async () => {
    pendingQueries.delete(from.id)
    try {
      const answer = await resolve(query)
      if (answer) await bot.answerInlineQuery(id, answer.results, answer.options)
    } catch (error) {
      logFailure('Telegram delivery', error)
    }
  }, 500)
  pendingQueries.set(from.id, timeout)
})
