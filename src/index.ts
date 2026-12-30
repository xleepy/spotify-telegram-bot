import 'dotenv/config'
import { Bot } from 'node-telegram-bot-api'
import { logFailure } from './failures.js'
import { createInlineHandler } from './inline-query.js'

const token = process.env.API_TOKEN
if (!token) throw new Error('API_TOKEN is missing')

const bot = new Bot(token)
const handleQuery = createInlineHandler(bot.api, process.env.DOOM_GAME_URL)
bot.on('inline_query', ctx => {
  const query = ctx.inlineQuery
  if (query) handleQuery(query.from.id, query.id, query.query)
})

void bot.startPolling().catch(error => {
  logFailure('Telegram polling', error)
  process.exitCode = 1
})
