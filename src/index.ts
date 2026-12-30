import 'dotenv/config'
import { logFailure } from './failures.js'
import { runTelegramBot } from './telegram.js'

const token = process.env.API_TOKEN
if (!token) throw new Error('API_TOKEN is missing')

void runTelegramBot(token, process.env.DOOM_GAME_URL).catch(error => {
  logFailure('Telegram polling', error)
  process.exitCode = 1
})
