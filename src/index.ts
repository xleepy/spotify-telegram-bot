import 'dotenv/config'
import { runTelegramBot } from './telegram.js'

const token = process.env.API_TOKEN
if (!token) throw new Error('API_TOKEN is missing')

const shutdown = new AbortController()
const stop = () => shutdown.abort()
process.once('SIGINT', stop)
process.once('SIGTERM', stop)

try {
  await runTelegramBot(token, process.env.DOOM_GAME_URL, shutdown.signal)
} catch {
  process.exitCode = 1
} finally {
  process.off('SIGINT', stop)
  process.off('SIGTERM', stop)
}
