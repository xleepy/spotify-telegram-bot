import 'dotenv/config'
import TelegramBot from 'node-telegram-bot-api'
import { createInlineHandler } from './inline-query.js'

const token = process.env.API_TOKEN
if (!token) throw new Error('API_TOKEN is missing')

const bot = new TelegramBot(token, { polling: true })
const handleQuery = createInlineHandler(bot, process.env.DOOM_GAME_URL)
bot.on('inline_query', ({ query, id, from }) => handleQuery(from.id, id, query))
