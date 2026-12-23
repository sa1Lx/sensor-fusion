// Regenerates the committed image assets from the built site:
//
//   src/assets/stills/NAME.webp, NAME-tall.webp   one still of each homepage set, for browsers without WebGL
//   public/favicon-32.png, public/apple-touch-icon.png
//   public/og/home.png, public/og/day-NN.png
//
// Usage: npm run build && npm run assets && npm run build
// Add `stills`, `icons` or `og` to make one group, and names of sets or days to make single files:
//   npm run assets stills apron map
//   npm run assets og day-03
// Needs Google Chrome and a graphics card. Run it after changing a set, the brand mark or a lesson title.

import { once } from 'node:events'
import { mkdirSync, readFileSync, readdirSync } from 'node:fs'
import { chromium } from 'playwright-core'
import sharp from 'sharp'
import { preview } from '../serve.mjs'
import { basePath } from '../site.config.mjs'

const groups = ['stills', 'icons', 'og']
const words = process.argv.slice(2)
const picked = words.filter(word => groups.includes(word)), names = words.filter(word => !groups.includes(word))
const wants = group => !picked.length || picked.includes(group)
const wanted = name => !names.length || names.includes(name)
const server = preview(0)
await once(server, 'listening')
const origin = `http://127.0.0.1:${server.address().port}${basePath}`
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'chrome', args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-gpu'] })
// The stage draws a lighter picture when the processor has to do the work. Such pictures must not be committed.
if (wants('stills') || wants('og')) {
  const page = await browser.newPage()
  const card = await page.evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl2'), info = gl?.getExtension('WEBGL_debug_renderer_info')
    return gl ? String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)) : 'none'
  })
  await page.close()
  if (/none|swiftshader|llvmpipe|softpipe|basic render|software/i.test(card)) {
    await browser.close()
    server.close()
    throw new Error(`The pictures need a graphics card. This browser draws with: ${card}`)
  }
}
mkdirSync('public/og', { recursive: true })
mkdirSync('src/assets/stills', { recursive: true })

// ----- Stills: one moment of each set, wide and upright. Progress is counted in beats, see src/scenes/rig/stage.ts. -----
const moments = { apron: 0.5, sensor: 0.5, silicon: 0.5, signal: 0.5, ramp: 0.8, strip: 0.5, cloud: 0.5, paddock: 0.5, map: 1.5 }
if (wants('stills')) {
  for (const [suffix, viewport, deviceScaleFactor] of [['', { width: 1600, height: 900 }, 1], ['-tall', { width: 414, height: 896 }, 2]]) {
    const context = await browser.newContext({ viewport, deviceScaleFactor, reducedMotion: 'reduce' })
    const page = await context.newPage()
    await page.goto(origin)
    await page.waitForSelector('html.live', { timeout: 60000 })
    await page.addStyleTag({ content: '.bar, .home-main, .skip { visibility: hidden !important }' })
    for (const [name, p] of Object.entries(moments).filter(([name]) => wanted(name))) {
      await page.evaluate(async ([name, p]) => {
        await window.__stage.prepare(name)
        window.__stage.cue(name, p)
      }, [name, p])
      await page.waitForTimeout(1500)
      const file = `src/assets/stills/${name}${suffix}.webp`
      await sharp(await page.screenshot()).webp({ quality: 78 }).toFile(file)
      console.log(file)
    }
    await context.close()
  }
}

// ----- Icons, rasterised from the SVG favicon. -----
if (wants('icons')) {
  const mark = readFileSync('public/favicon.svg')
  await sharp(mark, { density: 576 }).resize(32, 32).png().toFile('public/favicon-32.png')
  await sharp(mark, { density: 576 }).resize(180, 180).png().toFile('public/apple-touch-icon.png')
  console.log('public/favicon-32.png, public/apple-touch-icon.png')
}

// ----- Social images: 1200 by 630, photographed from the live pages, so they use their light, fonts and text. -----
if (wants('og')) {
  const context = await browser.newContext({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1, reducedMotion: 'reduce' })
  const page = await context.newPage()
  const shared = `
    .bar, .skip, .cursor, #sidebar, #shade { display: none !important }
    .og-brand { position: fixed; z-index: 99; left: 56px; bottom: 44px; display: flex; align-items: center; gap: 16px; font: 850 38px/1 var(--font-display); color: #f5f5f1 }
    .og-brand svg { width: 46px; height: 46px }`
  const brand = foot => page.evaluate(foot => {
    const element = document.createElement('div')
    element.className = 'og-brand always-dark'
    element.innerHTML = document.querySelector('.brand svg').outerHTML + foot
    document.body.append(element)
  }, foot)
  // 256 colours look the same here and make a third of the size. Messengers leave out previews that are too heavy.
  const save = async name => {
    const file = `public/og/${name}.png`
    await sharp(await page.screenshot()).png({ palette: true, effort: 10 }).toFile(file)
    console.log(file)
  }
  if (wanted('home')) {
    await page.goto(origin)
    await page.waitForSelector('html.live', { timeout: 60000 })
    await page.addStyleTag({ content: `${shared} .hero-actions, .hero .lamps { display: none !important } .hero .words { max-width: 21em !important } .hero-lede { font-size: 31px !important }` })
    await page.evaluate(() => { dispatchEvent(new Event('resize')); return document.fonts.ready })
    await page.waitForTimeout(1800)
    await save('home')
  }
  for (const id of readdirSync('content').filter(name => /^day-\d\d$/.test(name)).sort().filter(wanted)) {
    await page.goto(`${origin}${id}/`)
    if (await page.locator('.lesson-figure.staged').count()) await page.waitForSelector('.lesson-figure.has-scene canvas', { timeout: 60000 })
    await page.addStyleTag({
      content: `${shared}
        html, body { overflow: hidden !important; background: #000 !important }
        .lesson-main { margin: 0 !important; padding: 0 !important }
        .lesson-stage { position: fixed !important; inset: 0 !important; z-index: 50; width: 1200px !important; height: 630px !important; margin: 0 !important; aspect-ratio: auto !important }
        .lesson-title { position: fixed !important; z-index: 60; left: 56px !important; top: 48px !important; width: 660px !important; padding: 0 !important; margin: 0 !important }
        .lesson-title h1 { font-size: 78px !important; line-height: 0.92 !important }
        .lesson-title .lead, .lesson-title .lesson-day { display: none !important }
        /* A scene leaves room for its desk, so the desk keeps its place and is only hidden. */
        .lesson-scene [class$=-desk], .lesson-scene [class$=-desk] * { visibility: hidden !important }`
    })
    await brand(`Sensor Fusion, Day ${id.slice(4)}`)
    await page.evaluate(() => { dispatchEvent(new Event('resize')); return document.fonts.ready })
    await page.waitForTimeout(1800)
    await save(id)
  }
  await context.close()
}

await browser.close()
server.close()
