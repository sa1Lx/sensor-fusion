// Runs every check against the build in dist/. The parts do not depend on each
// other, so several run at the same time. `npm test` builds first.
//
//   node tests/run.mjs            all parts
//   node tests/run.mjs home       only the parts whose name contains "home"

import { spawn } from 'node:child_process'
import { readdirSync } from 'node:fs'
import { availableParallelism, freemem } from 'node:os'

const units = readdirSync('tests').filter(name => name.endsWith('.test.mjs') && name !== 'dev.test.mjs').map(name => `tests/${name}`)
const parts = [
  ['unit', ['--test', ...units]],
  ['static', ['tests/browser/static.mjs']],
  ['home stage', ['tests/browser/home.mjs', 'stage']],
  ['home sensor', ['tests/browser/home.mjs', 'sensor']],
  ['home phone', ['tests/browser/home.mjs', 'phone']],
  ['home estimate', ['tests/browser/home.mjs', 'estimate']],
  ['home links', ['tests/browser/home.mjs', 'links']],
  ['home widths', ['tests/browser/home.mjs', 'widths']],
  ['lessons wide', ['tests/browser/lessons.mjs', '1920', '1440']],
  ['lessons middle', ['tests/browser/lessons.mjs', '1024', '768']],
  ['lessons narrow', ['tests/browser/lessons.mjs', '390', '320']],
  ['scenes', ['tests/browser/scenes.mjs']],
  ['fallback still', ['tests/browser/fallback.mjs', 'still']],
  ['fallback plain', ['tests/browser/fallback.mjs', 'plain']],
  ['names', ['tests/browser/fallback.mjs', 'names']],
  ['dev server', ['tests/dev.test.mjs']]
]
const wanted = process.argv.slice(2)
const queue = parts.filter(([name]) => !wanted.length || wanted.some(word => name.includes(word)))
// Each browser needs a few cores and about a gigabyte.
const lanes = Math.max(1, Math.min(4, Math.floor(availableParallelism() / 3), Math.floor(freemem() / 1e9)))
const failed = []

async function lane() {
  for (let next; (next = queue.shift());) {
    const [name, args] = next, started = performance.now()
    let output = ''
    const child = spawn(process.execPath, args, { stdio: ['ignore', 'pipe', 'pipe'] })
    child.stdout.on('data', data => { output += data })
    child.stderr.on('data', data => { output += data })
    const code = await new Promise(resolve => child.on('close', resolve))
    if (code) failed.push(name)
    // Unit tests print a long report. Show it only when something is wrong.
    if (code || name !== 'unit') process.stdout.write(output)
    console.log(`${code ? 'FAILED' : 'ok'}  ${name}  ${((performance.now() - started) / 1000).toFixed(0)} s`)
  }
}
await Promise.all(Array.from({ length: lanes }, lane))
if (failed.length) { console.error(`Failed: ${failed.join(', ')}`); process.exit(1) }
console.log('All checks passed.')
