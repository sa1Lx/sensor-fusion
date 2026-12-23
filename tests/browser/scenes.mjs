// The 3D scenes that open the lessons, the page for a missing address and the Back button.

import assert from 'node:assert/strict'
import { presets, simulate } from '../../content/day-01/media/model.js'
import { days, fits, part, picture, setValue, watch } from './shared.mjs'

await part('Lesson scenes and the 404 page', async ({ browser, base }) => {
  const page = await browser.newPage()
  const errors = watch(page)
  let opened = 0
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 844 })
    for (const day of days) {
      await page.goto(base + day + '/')
      if (!(await page.locator('.lesson-figure.staged').count())) continue
      opened++
      // The stage has its size before the scene arrives, so the text below it does not move.
      const before = await page.locator('.lesson-stage').boundingBox()
      await page.waitForSelector('.lesson-figure.has-scene .lesson-scene canvas', { timeout: 40000 })
      const after = await page.locator('.lesson-stage').boundingBox()
      assert.deepEqual([after.width, after.height].map(Math.round), [before.width, before.height].map(Math.round), `${day} stage changed size at ${width}`)
      const canvas = page.locator('.lesson-scene canvas').first()
      assert.equal(await canvas.getAttribute('role'), 'img', `${day} scene canvas has no role`)
      assert((await canvas.getAttribute('aria-label') || '').length > 30, `${day} scene has no description`)
      await page.waitForFunction(() => getComputedStyle(document.querySelector('.lesson-stage > .fig')).visibility === 'hidden')
      assert(await page.locator('.lesson-figure figcaption').isVisible(), `${day} lost its caption`)
      assert(await fits(page), `${day} overflows at ${width} with its scene`)
      // Controls of the scene can be reached with a finger and have a name, also where their label is not shown.
      for (const control of await page.locator('.lesson-scene :is(button, input, select)').all()) {
        if (!(await control.isVisible())) continue
        const name = await control.evaluate(element => element.getAttribute('aria-label') || element.labels?.[0]?.innerText || element.innerText || '')
        assert(name.trim().length > 1, `${day} has a control without a name at ${width}`)
      }
      await picture(page, `scene-${day}-${width}`)
    }
  }
  assert(opened >= 6, 'the three lessons should each open with a scene at both widths')
  assert.deepEqual(errors, [])
  await page.close()

  // A missing address gets the site's own 404 page, usable at any depth.
  const lost = await browser.newPage()
  const lostErrors = []
  lost.on('pageerror', error => lostErrors.push(error.message))
  lost.on('response', response => {
    if (response.status() >= 400 && response.request().resourceType() !== 'document') lostErrors.push(`${response.status()} ${response.url()}`)
  })
  for (const width of [1440, 390]) {
    await lost.setViewportSize({ width, height: 844 })
    const response = await lost.goto(base + 'day-09/no/such/page/')
    assert.equal(response.status(), 404)
    assert.equal(await lost.textContent('h1'), 'Page not found')
    await lost.evaluate(() => document.fonts.ready)
    assert.equal(await lost.evaluate(() => getComputedStyle(document.querySelector('.bar')).position), 'fixed', 'the 404 page lost its styles')
    assert(await fits(lost), `404 page overflows at ${width}`)
    assert.equal(await lost.locator('main .pages a').count(), days.length + 1)
    await lost.keyboard.press('Control+k')
    await lost.fill('input[type=search]', 'bias')
    await lost.waitForSelector('#results a')
    // Each result shows where the word stands, and marks it.
    assert(await lost.locator('#results a').count() > 3)
    assert.match(await lost.textContent('#found'), /^\d+ results$/)
    assert.match((await lost.locator('#results mark').first().textContent()).toLowerCase(), /^bias$/)
    assert(await fits(lost), `the search overflows at ${width}`)
    await lost.keyboard.press('Escape')
    assert.equal(await lost.evaluate(() => document.querySelector('#finder').open), false, 'one Escape closes the search')
    await picture(lost, `missing-${width}`)
    await lost.locator('main .pages a').nth(1).click()
    await lost.waitForURL(base + 'day-01/')
    assert.equal(await lost.textContent('article h1'), 'Introduction to Sensor Fusion')
  }
  assert.deepEqual(lostErrors, [])
})

// The run of Day 01 shows what the model of the lesson works out, wherever the reader puts the marker.
await part('Day 01 scene', async ({ browser, base }) => {
  const { samples } = simulate(presets.find(([name]) => name === 'Combined sensor errors').slice(1))
  const computed = seconds => {
    const now = samples[Math.round(seconds / 12 * (samples.length - 1))]
    return ['truth', 'wheel', 'imu', 'v'].map(key => now[key].toFixed(1).replace('-', '\u2212'))
  }
  for (const reducedMotion of ['no-preference', 'reduce']) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 844 }, reducedMotion })
    const page = await context.newPage()
    const errors = watch(page)
    await page.goto(base + 'day-01/')
    await page.waitForSelector('.lesson-figure.has-scene .lesson-scene canvas', { timeout: 40000 })
    const shown = () => page.locator('.tr-read dd span').allTextContents()
    if (reducedMotion === 'reduce') {
      assert.deepEqual(await shown(), computed(10.24), 'the still stands in the lockup')
      assert.equal(await page.locator('.tr-play').count(), 0)
    }
    for (const [seconds, slip] of [[2.6, ['Wheelspin']], [6.5, []], [10.24, ['Lockup']]]) {
      await setValue(page, '.tr-strip input', seconds)
      assert.deepEqual(await shown(), computed(seconds), `wrong readings at ${seconds} s`)
      assert.deepEqual(await page.locator('.tr-slip.on').allTextContents(), slip)
    }
    await page.locator('.tr-strip input').press('ArrowRight')
    assert.match(await page.textContent('.tr-time'), /^10\.4 s$/)
    if (reducedMotion !== 'reduce') {
      const label = () => page.getAttribute('.tr-play', 'aria-label')
      assert.equal(await label(), 'Play', 'moving the marker stops the run')
      await page.click('.tr-play')
      assert.equal(await label(), 'Pause')
      await page.click('.tr-play')
      assert.equal(await label(), 'Play')
    }
    assert.deepEqual(errors, [])
    await context.close()
  }
})

// The fader of Day 02 answers with the numbers of the filter, in motion and in the still.
await part('Day 02 scene', async ({ browser, base }) => {
  for (const reducedMotion of ['no-preference', 'reduce']) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 844 }, reducedMotion })
    const page = await context.newPage()
    const errors = watch(page)
    await page.goto(base + 'day-02/')
    await page.waitForSelector('.kalman.ready', { timeout: 40000 })
    const shown = () => page.evaluate(() => ['noise', 'gain', 'mean', 'sigma', 'share'].map(name => document.querySelector(`.kalman [data-out=${name}]`).textContent))
    const example = ['0.39 m/s', '0.40', '15.60', '0.24', '40%']
    assert.deepEqual(await shown(), example, 'the scene opens with the worked example of the lesson')
    await setValue(page, '#kalman-noise', 0.2)
    assert.deepEqual(await shown(), ['0.20 m/s', '0.71', '15.76', '0.17', '71%'], 'a better wheel reading pulls the estimate towards it')
    await setValue(page, '#kalman-noise', 0.8)
    assert.deepEqual(await shown(), ['0.80 m/s', '0.14', '15.47', '0.29', '14%'], 'a noisy wheel reading leaves the prediction in charge')
    await page.locator('.kalman-fader button').click()
    assert.deepEqual(await shown(), example, 'Reset brings the worked example back')
    assert.deepEqual(errors, [])
    await context.close()
  }
})

// The light of Day 03 stands where a constant bias puts it: e = b t for velocity and b t squared over 2 for position.
await part('Day 03 scene', async ({ browser, base }) => {
  const bias = 0.01
  for (const reducedMotion of ['no-preference', 'reduce']) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 844 }, reducedMotion })
    const page = await context.newPage()
    const errors = watch(page)
    await page.goto(base + 'day-03/')
    await page.waitForSelector('.drift-ui.ready', { timeout: 40000 })
    const still = reducedMotion === 'reduce', fader = page.locator('.drift-desk input[type=range]')
    const shown = () => page.evaluate(() => ['t', 'v', 'x', 'at'].map(name => document.querySelector(`.drift-ui [data-${name}]`).textContent))
    const computed = t => [String(t), (bias * t).toFixed(2), (bias * t ** 2 / 2).toFixed(1), (bias * t ** 2 / 2).toFixed(1) + ' m']
    if (still) {
      assert.deepEqual(await shown(), computed(90), 'the still shows a minute and a half')
      assert.equal(await page.locator('.drift-play, .drift-note').count(), 0, 'nothing plays with reduced motion')
    }
    for (const seconds of [10, 60, 120, 300]) {
      await setValue(page, '.drift-desk input[type=range]', seconds)
      assert.deepEqual(await shown(), computed(seconds), `wrong errors after ${seconds} s`)
    }
    assert.equal(await fader.getAttribute('aria-valuetext'), '300 seconds, position error 450.0 metres')
    if (!still) {
      const name = () => page.getAttribute('.drift-play', 'aria-label')
      assert.equal(await name(), 'Play again', 'at the end the run can start again')
      await setValue(page, '.drift-desk input[type=range]', 30)
      assert.equal(await name(), 'Play')
      await page.click('.drift-play')
      assert.equal(await name(), 'Pause')
      await page.waitForFunction(() => Number(document.querySelector('.drift-ui [data-t]').textContent) > 30)
      await page.click('.drift-play')
      assert.equal(await name(), 'Play')
    }
    assert.deepEqual(errors, [])
    await context.close()
  }
})

// In the low window of a small laptop the picture and its controls are in view together.
await part('Low window', async ({ browser, base }) => {
  const page = await browser.newPage({ viewport: { width: 1366, height: 650 } })
  const errors = watch(page)
  for (const day of days) {
    await page.goto(base + day + '/')
    if (!(await page.locator('.lesson-figure.staged').count())) continue
    await page.waitForSelector('.lesson-figure.has-scene .lesson-scene canvas', { timeout: 40000 })
    for (const control of await page.locator('.lesson-scene :is(button, input)').all()) {
      const box = await control.boundingBox()
      if (box) assert(box.y + box.height <= 650, `${day} hides a control of its scene below the window`)
    }
    // The words above and the controls below keep apart.
    const words = await page.locator('.lesson-title').evaluate(element => element.lastElementChild.getBoundingClientRect().bottom)
    const first = Math.min(...await page.locator('.lesson-scene :is(button, input)').evaluateAll(list => list.map(element => element.getBoundingClientRect().top)))
    assert(first > words, `${day} has words on its controls`)
  }
  await picture(page, 'low-window')
  assert.deepEqual(errors, [])
  await page.close()
})

// A reader who follows a link and comes back finds the page as it was, with its picture.
await part('Back button', async ({ browser, base }) => {
  const page = await browser.newPage({ viewport: { width: 1200, height: 800 } })
  const errors = watch(page)
  await page.addInitScript(() => addEventListener('pageshow', () => { window.__back = performance.now() }))
  for (const [address, ready] of [['day-02/', '.lesson-figure.has-scene .lesson-scene canvas'], ['', 'html.live #stage']]) {
    await page.goto(base + address)
    await page.waitForSelector(ready, { timeout: 40000 })
    await page.goto(base + 'day-03/')
    await page.goBack({ waitUntil: 'commit' })
    await page.waitForFunction(() => window.__back)
    await page.waitForSelector(ready, { timeout: 40000 })
    const canvas = page.locator(ready).last()
    assert(await canvas.evaluate(element => !element.getContext('webgl2').isContextLost()), `/${address} comes back without its picture`)
  }
  assert.deepEqual(errors, [])
}, { backCache: true })
