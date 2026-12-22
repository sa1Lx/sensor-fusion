// The development server has to answer the same addresses as the built site,
// including the files in each lesson's media folder. The browser checks run
// against dist/, so this is the only test that exercises `npm run dev`.

import assert from 'node:assert/strict'
import { readdirSync } from 'node:fs'
import { dev } from 'astro'
import { basePath } from '../site.config.mjs'

// Its own port and cache folder, so it can run beside a development server that is already open.
const server = await dev({ logLevel: 'silent', server: { port: 4391 }, vite: { cacheDir: 'node_modules/.vite-dev-test' } })
let failure
try {
  const origin = `http://127.0.0.1:${server.address.port}${basePath}`
  const expected = [['', 'text/html'], ['search.json', 'application/json'], ['sitemap.xml', 'application/xml'], ['robots.txt', 'text/plain']]
  for (const day of readdirSync('content').filter(name => /^day-\d\d$/.test(name)).sort()) {
    expected.push([`${day}/`, 'text/html'])
    for (const entry of readdirSync(`content/${day}/media`, { withFileTypes: true })) {
      if (!entry.isFile()) continue
      const type = { css: 'text/css', js: 'text/javascript', svg: 'image/svg+xml', jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' }[entry.name.split('.').pop()]
      if (type) expected.push([`${day}/media/${entry.name}`, type])
    }
  }
  for (const [path, type] of expected) {
    const response = await fetch(origin + path)
    assert.equal(response.status, 200, `dev server answered ${response.status} for ${path}`)
    assert(response.headers.get('content-type')?.startsWith(type), `dev server sent ${response.headers.get('content-type')} for ${path}`)
    await response.arrayBuffer()
  }
  const missing = await fetch(origin + 'day-01/media/no-such-file.png')
  assert.equal(missing.status, 404)
  await missing.arrayBuffer()
  console.log(`Development server passed (${expected.length} addresses).`)
} catch (error) {
  failure = error
} finally {
  await server.stop()
}
if (failure) console.error(failure)
// The file watchers of the development server can keep the process alive.
process.exit(failure ? 1 : 0)
