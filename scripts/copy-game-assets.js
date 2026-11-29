import { copyFileSync, mkdirSync } from 'node:fs'

const source = new URL('../game/', import.meta.url)
const output = new URL('../dist/game/', import.meta.url)

mkdirSync(output, { recursive: true })
for (const name of ['index.html', 'style.css']) {
  copyFileSync(new URL(name, source), new URL(name, output))
}
