import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { devNull } from 'node:os'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const fixture = fileURLToPath(new URL('./fixtures/active-extraction.js', import.meta.url))

for (const signal of ['SIGINT', 'SIGTERM']) {
  test(`${signal} shuts down cleanly during extraction`, () => {
    const result = spawnSync(process.execPath, [fixture, signal], {
      env: { SYSTEMROOT: process.env.SYSTEMROOT, API_TOKEN: '123:test', DOTENV_CONFIG_PATH: devNull },
      encoding: 'utf8',
      timeout: 8_000,
      killSignal: 'SIGKILL',
      windowsHide: true,
    })
    assert.ifError(result.error)
    assert.equal(result.signal, null)
    assert.equal(result.status, 0, result.stderr)
  })
}
