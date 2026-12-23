// The site without its extras. Three parts, so that they can run side by side:
//
//   node tests/browser/fallback.mjs still   reduced motion: every beat is a composed still
//   node tests/browser/fallback.mjs plain   no WebGL, and no scripts at all
//   node tests/browser/fallback.mjs names   every link and control can be found by its name

import assert from 'node:assert/strict'
import { days, fits, part, picture, setValue, watch } from './shared.mjs'

const wanted = process.argv.slice(2)
const runs = name => !wanted.length || wanted.includes(name)

if (runs('still')) await part('Reduced motion', async ({ browser, base }) => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' })
  const page = await context.newPage()
  const errors = watch(page)
  await page.goto(base)
  await page.waitForSelector('html.live', { timeout: 60000 })
  const frames = () => page.evaluate(() => window.__stage.renderer.info.render.frame)
  // Every beat is a composed still: once it is drawn, nothing moves by itself.
  const beats = await page.locator('.act [data-beat]').count()
  assert(beats >= 9)
  for (let i = 0; i < beats; i++) {
    await page.locator('.act [data-beat]').nth(i).evaluate(element => element.scrollIntoView({ block: 'center' }))
    const settled = async () => { const before = await frames(); await page.waitForTimeout(350); return await frames() === before }
    let quiet = false
    for (let tries = 0; tries < 60 && !quiet; tries++) quiet = await settled()
    assert(quiet, `beat ${i} keeps moving with reduced motion`)
  }
  assert(await fits(page))
  // The drift opens at its end, and a run jumps there without playing.
  assert.match(await page.textContent('#rig-x'), /^\s*450\.0\s*m/)
  await page.locator('#rig-play').click()
  assert.match(await page.textContent('#rig-x'), /^\s*450\.0\s*m/)
  // The animated cursor is left out when reduced motion is requested.
  await page.mouse.move(600, 400)
  await page.mouse.move(640, 430, { steps: 4 })
  assert.equal(await page.locator('.cursor').count(), 0)
  // A lesson scene still appears, as a composed still.
  for (const day of days) {
    await page.goto(base + day + '/')
    await page.waitForSelector('.lesson-figure.has-scene .lesson-scene canvas', { timeout: 60000 })
  }
  assert.deepEqual(errors, [])
  await context.close()
})

if (runs('plain')) await part('No WebGL and no scripts', async ({ browser, base }) => {
  for (const width of [1440, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 844 } })
    const errors = watch(page)
    await page.goto(base)
    await page.waitForSelector('html.no-stage', { timeout: 20000 })
    // Each act shows a still, or its own drawing, in place of the live picture.
    for (const act of await page.locator('.act').all()) {
      await act.locator('[data-beat]').first().evaluate(element => element.scrollIntoView({ block: 'center' }))
      const name = await act.getAttribute('data-set')
      const stand = act.locator('.still[data-wide], .drawing img').first()
      await stand.evaluate(image => image.decode())
      assert(await stand.evaluate(image => image.naturalWidth > 200 && Number(getComputedStyle(image).opacity) > 0), `${name} shows nothing without WebGL`)
      assert(await act.locator('h1, h2').first().isVisible() || name === 'apron', `${name} lost its heading`)
      await picture(page, `plain-${name}-${width}`)
    }
    assert(await fits(page), `the homepage overflows at ${width} without WebGL`)
    // The experiments do not need the picture.
    await setValue(page, '#rig-time', 60)
    assert.match(await page.textContent('#rig-x'), /^\s*18\.0\s*m/)
    await page.locator('#cloud-bias').check()
    await setValue(page, '#cloud-time', 300)
    assert.match(await page.textContent('#cloud-shift'), /^\s*450\.0\s*m/)
    // A link into the page still leads to its words, although the acts above have become shorter.
    for (const id of ['silicon', 'estimate', 'drift', 'path']) {
      await page.goto('about:blank')
      await page.goto(base + '#' + id)
      await page.waitForSelector('html.no-stage', { timeout: 20000 })
      await page.waitForTimeout(150)
      const place = await page.locator('#' + id).evaluate(beat => ({ top: beat.getBoundingClientRect().top, window: innerHeight }))
      assert(Math.abs(place.top) < place.window * 0.3, `#${id} is ${Math.round(place.top)} px from the top of the window at ${width} without WebGL`)
    }
    await page.evaluate(() => scrollTo(0, 0))
    await page.locator('#resume').click()
    await page.waitForURL(base + 'day-01/')
    // The lesson keeps its plain figure when the 3D scene cannot run.
    await page.waitForLoadState('load')
    await page.waitForTimeout(800)
    assert.equal(await page.locator('.lesson-figure.has-scene').count(), 0)
    assert(await page.locator('.lesson-stage > .fig').isVisible(), 'the plain figure is the fallback without WebGL')
    assert.deepEqual(errors, [])
    await page.close()
  }

  // Without scripts the text, the links and the stills are all there.
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, javaScriptEnabled: false })
  const page = await context.newPage()
  await page.goto(base)
  assert.equal(await page.locator('.lesson').count(), days.length)
  assert(await page.locator('noscript img.still, img.still:not([hidden])').count() > 0)
  await page.locator('#resume').click()
  await page.waitForURL(base + 'day-01/')
  assert.equal(await page.textContent('article h1'), 'Introduction to Sensor Fusion')
  await context.close()
}, { webgl: false })

// Speech control and screen readers find a control by its name, so the name has to hold the words that can be seen on it.
if (runs('names')) await part('Names of links and controls', async ({ browser, base }) => {
  const page = await browser.newPage()
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 844 })
    for (const path of ['', ...days.map(day => `${day}/`), '404.html']) {
      await page.goto(base + path)
      const wrong = await page.evaluate(() => {
        const tidy = text => text.replace(/\s+/g, ' ').trim().toLowerCase()
        const read = element => [...element.childNodes].map(node => {
          if (node.nodeType === Node.TEXT_NODE) return node.data
          if (node.nodeType !== Node.ELEMENT_NODE || node.ariaHidden === 'true' || !node.checkVisibility()) return ''
          return node.matches('img') ? node.alt : read(node)
        }).join(' ')
        return [...document.querySelectorAll('a[href], button, input, select, summary')].flatMap(element => {
          if (!element.checkVisibility({ visibilityProperty: true }) || element.closest('[aria-hidden=true], [inert]')) return []
          const seen = tidy(read(element)), label = tidy(element.ariaLabel || '')
          const named = label || seen || tidy([...element.labels || []].map(read).join(' ')) || tidy(document.getElementById(element.getAttribute('aria-labelledby'))?.textContent || '')
          if (named && (!label || label.includes(seen))) return []
          return [`${element.outerHTML.slice(0, 120)} is called "${named}" and shows "${seen}"`]
        })
      })
      assert.deepEqual(wrong, [], `${path || 'the homepage'} at ${width}`)
    }
  }
}, { webgl: false })
