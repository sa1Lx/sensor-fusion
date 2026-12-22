// Regenerates the committed image assets from the built site:
//
//   src/assets/imu-poster.webp     still of the 3D model, shown until WebGL is ready
//   src/assets/imu-exploded.webp   still of the exploded view, for browsers without WebGL
//   public/favicon-32.png, public/apple-touch-icon.png
//   public/og/home.png, public/og/day-NN.png
//
// Usage: npm run build && npm run assets && npm run build
// Needs Google Chrome. Run it after changing the model, the brand mark or a lesson title.

import { once } from 'node:events'
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { chromium } from 'playwright-core'
import sharp from 'sharp'
import { preview } from '../serve.mjs'
import { basePath } from '../site.config.mjs'

const only = process.argv.slice(2)
const wants = name => !only.length || only.includes(name)
const server = preview(0)
await once(server, 'listening')
const origin = `http://127.0.0.1:${server.address().port}${basePath}`
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-gpu'] })
mkdirSync('public/og', { recursive: true })
mkdirSync('src/assets', { recursive: true })

// ----- Stills of the model. The crop is a square, 90% of the viewport height, centred on the lens axis. -----
const size = { width: 1800, height: 1000 }
const stills = [
  { name: 'imu-poster', scroll: '#top', shiftX: 0.235, shiftY: 0.03 },
  { name: 'imu-exploded', scroll: '#inside', shiftX: 0.12, shiftY: 0 }
]
if (wants('stills')) {
  const context = await browser.newContext({ viewport: size, deviceScaleFactor: 1.5, reducedMotion: 'reduce' })
  const page = await context.newPage()
  await page.goto(origin)
  await page.addStyleTag({
    content: `html, body, .story, .stage { background: none !important }
      .stage::before, .stage-poster, .stage-plot, .stage-leaders, .stage-labels, .hud, .scene-rail, .bar, .scenes > *, .drift, .path { visibility: hidden !important }`
  })
  await page.waitForSelector('.stage.ready', { timeout: 30000 })
  for (const still of stills) {
    await page.evaluate(selector => document.querySelector(selector).scrollIntoView({ block: 'center' }), still.scroll)
    await page.waitForTimeout(2500)
    const side = size.height * 0.9
    const clip = {
      x: size.width / 2 + still.shiftX * size.width - side / 2,
      y: size.height / 2 - still.shiftY * size.height - side / 2,
      width: side, height: side
    }
    const png = await page.screenshot({ omitBackground: true, clip })
    // Fade the bench light out before the crop edge, so the still has no visible boundary.
    const fade = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1080"><radialGradient id="g"><stop offset="0.76" stop-color="#fff"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient><rect width="1080" height="1080" fill="url(#g)"/></svg>`)
    await sharp(png).resize(1080, 1080).composite([{ input: fade, blend: 'dest-in' }]).webp({ quality: 82, alphaQuality: 90 }).toFile(`src/assets/${still.name}.webp`)
    console.log(`src/assets/${still.name}.webp`)
  }
  await context.close()
}

// ----- Icons, rasterised from the SVG favicon. -----
if (wants('icons')) {
  // The SVG favicon follows the colour scheme. The PNG fallbacks cannot, so they carry their own dark tile.
  const inner = readFileSync('public/favicon.svg', 'utf8')
    .replace(/<style>.*?<\/style>/, '').replace('class="r"', 'stroke="#b7bbc0"').replace('class="a"', 'stroke="#f2f1ed"')
    .replace(/^<svg[^>]*>|<\/svg>\s*$/g, '')
  const tile = (side, inset, radius) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${side} ${side}">
    <rect width="${side}" height="${side}" rx="${radius}" fill="#090a0b"/>
    <svg x="${inset}" y="${inset}" width="${side - inset * 2}" height="${side - inset * 2}" viewBox="0 0 32 32" fill="none">${inner}</svg></svg>`)
  await sharp(tile(32, 3, 6), { density: 288 }).resize(32, 32).png().toFile('public/favicon-32.png')
  await sharp(tile(180, 26, 0), { density: 144 }).resize(180, 180).png().toFile('public/apple-touch-icon.png')
  console.log('public/favicon-32.png, public/apple-touch-icon.png')
}

// ----- Social images: 1200 by 630, built from the live page so they use its fonts, tokens and figures. -----
if (wants('og')) {
  const context = await browser.newContext({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1, reducedMotion: 'reduce' })
  const page = await context.newPage()
  const card = `
    html, body { background: #090a0b !important; overflow: hidden }
    .og { position: fixed; inset: 0; z-index: 999; display: grid; grid-template-columns: minmax(0, 1fr) 470px; align-items: center; gap: 30px;
      padding: 64px 70px 60px; color: #f2f1ed; background: #090a0b;
      background-image: linear-gradient(#ffffff0a 1px, transparent 1px), linear-gradient(90deg, #ffffff0a 1px, transparent 1px); background-size: 30px 30px }
    .og-brand { position: absolute; left: 70px; top: 52px; display: flex; align-items: center; gap: 14px; font: 600 25px/1 var(--font-display); font-stretch: 112%; letter-spacing: -0.01em }
    .og-brand svg { width: 40px; height: 40px }
    .og-foot { position: absolute; left: 70px; bottom: 50px; font: 500 21px/1 var(--font-mono); color: #9ca0a4 }
    .og h1 { margin: 0; font: 620 var(--size)/0.98 var(--font-display); font-stretch: 118%; letter-spacing: -0.035em; text-wrap: balance }
    .og p { margin: 26px 0 0; font: 400 28px/1.36 var(--font-sans); color: #c8c9c9; max-width: 19em }
    .og-art { display: grid; place-items: center }
    .og-art img { width: 560px; height: 560px; margin: 0 -45px }
    .og-art svg { width: 470px; height: auto; overflow: visible }
    .og-art .fig text, .og-art .fig .axis-text { display: none }`
  const build = async ({ title, text, foot, art, size: fontSize }) => {
    await page.addStyleTag({ content: card })
    await page.evaluate(({ title, text, foot, art, fontSize }) => {
      const mark = document.querySelector('.brand svg').outerHTML
      const element = document.createElement('div')
      element.className = 'og always-dark'
      element.innerHTML = `<div class="og-brand">${mark}Sensor Fusion</div>
        <div><h1 style="--size:${fontSize}px">${title}</h1><p>${text}</p></div>
        <div class="og-art">${art}</div><div class="og-foot">${foot}</div>`
      document.body.append(element)
    }, { title, text, foot, art, fontSize })
    await page.evaluate(() => document.fonts.ready)
    await page.waitForTimeout(400)
  }
  await page.goto(origin)
  const poster = `data:image/webp;base64,${readFileSync('src/assets/imu-poster.webp').toString('base64')}`
  await build({
    title: 'Sensor<br>Fusion.', size: 118, foot: 'A learning path for Formula Student',
    text: 'How imperfect measurements become reliable estimates of motion.', art: `<img src="${poster}" alt="">`
  })
  await page.screenshot({ path: 'public/og/home.png' })
  console.log('public/og/home.png')
  for (const id of readdirSync('content').filter(name => /^day-\d\d$/.test(name)).sort()) {
    await page.goto(`${origin}${id}/`)
    const lesson = await page.evaluate(() => ({
      title: document.querySelector('article h1').textContent,
      text: document.querySelector('.lead').textContent.trim(),
      art: document.querySelector('.lesson-figure svg')?.outerHTML ?? ''
    }))
    const length = lesson.title.length
    await build({ ...lesson, size: length > 34 ? 56 : length > 26 ? 64 : 72, foot: `Day ${id.slice(4)}` })
    await page.screenshot({ path: `public/og/${id}.png` })
    console.log(`public/og/${id}.png`)
  }
  await context.close()
}

await browser.close()
server.close()
