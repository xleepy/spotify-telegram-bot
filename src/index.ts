import 'dotenv/config'
import { runTelegramBot } from './telegram.js'

const token = process.env.API_TOKEN
if (!token) throw new Error('API_TOKEN is missing')

const shutdown = new AbortController()
const stop = () => shutdown.abort()
// Keep both listeners until cleanup finishes so execa's signal-exit won't re-raise the signal.
process.on('SIGINT', stop)
process.on('SIGTERM', stop)

try {
  await runTelegramBot(token, process.env.DOOM_GAME_URL, shutdown.signal)
} catch {
  process.exitCode = 1
} finally {
  process.off('SIGINT', stop)
  process.off('SIGTERM', stop)
}
