// The files in dist/: metadata, sitemap, social images, the 404 page and
// everything that must not be there. No browser needed.

import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { basePath } from '../../site.config.mjs'

const html = name => readFileSync(`dist/${name}`, 'utf8')
const days = readdirSync('content').filter(name => /^day-\d\d$/.test(name)).sort()
const home = html('index.html')
assert.match(home, /<link rel="canonical" href="https?:\/\/[^"]+\/">/)
assert.match(home, /<meta name="description" content="[^"]{60,}">/)
assert.match(home, /"@type":"WebSite"/)

const pages = ['index.html', ...days.map(day => `${day}/index.html`)]
for (const file of pages) {
  const text = html(file)
  // Advertising is off: no ad markup, no publisher script and no reserved space anywhere.
  assert.doesNotMatch(text, /adsbygoogle|googlesyndication|class="ad[ "]/, `${file} contains ad markup`)
  assert.doesNotMatch(text, /—/, `${file} contains an em dash`)
  assert.equal((text.match(/<h1[ >]/g) || []).length, 1, `${file} needs exactly one h1`)
  assert.match(text, /<meta property="og:image" content="[^"]+\.png">/)
  // The author is credited once, in the footer, and not in metadata.
  assert.equal(text.split('Sailesh').length - 1, 1, `${file} names the author outside the footer`)
  assert.match(text, /Authored by Sailesh/)
}
const titles = new Set(pages.map(file => html(file).match(/<title>(.*?)<\/title>/)[1]))
assert.equal(titles.size, pages.length, 'page titles must be unique')

// The car model carries no lettering of any kind: no names, logos or numbers. Its source has no way to draw any.
for (const entry of readdirSync('src/scenes/car', { recursive: true, withFileTypes: true })) {
  if (!entry.isFile()) continue
  const source = readFileSync(`${entry.parentPath}/${entry.name}`, 'utf8')
  assert.doesNotMatch(source, /fillText|strokeText|TextGeometry|createWord|glyphShapes/, `${entry.name} draws text on the car`)
}

for (const day of days) {
  assert.match(html('sitemap.xml'), new RegExp(`<loc>[^<]+/${day}/</loc>`))
  assert(existsSync(`dist/og/${day}.png`), `missing social image for ${day}. Run "npm run build", then "npm run assets og", then build again.`)
  assert.match(html(`${day}/index.html`), /"@type":\["TechArticle","LearningResource"\]|"@type":"TechArticle"/)
}
// No page asks for the 3D engine in its HTML. It is fetched by script after the page has loaded.
const engine = readdirSync('dist/_astro').filter(name => name.endsWith('.js') && /WebGLRenderer/.test(html(`_astro/${name}`)))
assert(engine.length > 0, 'the 3D engine is missing from the build')
for (const file of pages) for (const name of engine) assert(!html(file).includes(name), `${file} loads the 3D engine before the page`)

assert.match(html('robots.txt'), /Sitemap: https?:\/\/\S+\/sitemap\.xml/)
for (const file of ['favicon.svg', 'favicon-32.png', 'apple-touch-icon.png', 'og/home.png', 'search.json']) assert(existsSync(`dist/${file}`), `missing ${file}`)

// The search shows passages of the index, so it holds words and no markup.
const index = JSON.parse(html('search.json'))
assert(index.length > 60)
for (const { day, label, body, href } of index) {
  assert.match(day, /^Day \d\d$/)
  assert(label && href.startsWith(day.toLowerCase().replace(' ', '-') + '/'), `${href} is not a place in ${day}`)
  assert.doesNotMatch(label + body, /\*\*|\]\(|\{\{|\}\}|\$|<\/?[a-z]|\\[a-z]| · |—/, `the search text of ${href} holds markup`)
}

// The sound reads its numbers from the page. If one of these elements got a new name, its voice would be silent and nobody would notice.
const voices = readFileSync('src/scripts/sound.ts', 'utf8')
const sources = new Set([...voices.matchAll(/text\('#([\w-]+)/g)].map(match => match[1]))
assert(sources.size > 10)
for (const id of sources) assert(home.includes(`id="${id}"`), `the sound listens to #${id}, which is not on the homepage`)

// The 404 page is served for any missing address, at any depth: no canonical address,
// kept out of search engines, and every link and asset starts from the base path.
const missing = html('404.html')
assert.match(missing, /<meta name="robots" content="noindex">/)
assert.doesNotMatch(missing, /rel="canonical"|property="og:url"/)
assert.doesNotMatch(html('sitemap.xml'), /404/)
assert.equal((missing.match(/<h1[ >]/g) || []).length, 1, '404.html needs exactly one h1')
assert.doesNotMatch(missing, /adsbygoogle|googlesyndication|class="ad[ "]|—/)
const addresses = [...missing.matchAll(/\s(?:href|src)="([^"]+)"/g)].map(match => match[1])
assert(addresses.length > 10)
for (const address of addresses) {
  assert(address.startsWith(basePath) || /^(https?:|#)/.test(address), `404.html has a relative address: ${address}`)
}

// The stylesheets keep the system pointer.
for (const name of readdirSync('dist/_astro').filter(file => file.endsWith('.css'))) {
  assert.doesNotMatch(html(`_astro/${name}`), /(^|[{;])cursor:\s*none/, `${name} hides the system pointer`)
}
console.log('Metadata, sitemap, social images, the 404 page and disabled advertising passed.')
