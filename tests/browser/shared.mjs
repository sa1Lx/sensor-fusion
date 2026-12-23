// Shared by the browser checks. Each part starts its own copy of the site and
// its own browser, so the parts can run side by side. Needs Google Chrome
// (set BROWSER_CHANNEL to use another installed Chromium browser).

import { once } from 'node:events'
import { mkdirSync, readdirSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { preview } from '../../serve.mjs'
import { basePath } from '../../site.config.mjs'

export const days = readdirSync('content').filter(name => /^day-\d\d$/.test(name)).sort()

/** Serves dist/, opens a browser, runs the checks and closes both whatever happens. */
export async function part(name, run, { webgl = true, backCache = false } = {}) {
  const started = performance.now()
  const server = preview(0)
  await once(server, 'listening')
  const origin = `http://127.0.0.1:${server.address().port}`
  const browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL || 'chrome',
    // Test browsers load a page again on Back. A reader's browser often brings it back as it was.
    ignoreDefaultArgs: backCache ? ['--disable-back-forward-cache'] : [],
    // Software WebGL, so that the 3D scenes also run on machines without a graphics card.
    args: webgl ? ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-gpu'] : ['--disable-gpu', '--disable-3d-apis']
  })
  try {
    await run({ browser, origin, base: origin + basePath })
    console.log(`${name} passed in ${((performance.now() - started) / 1000).toFixed(0)} s.`)
  } finally {
    await browser.close()
    server.close()
  }
}

/** Collects script errors and failed requests. Every part ends by checking that the list is empty. */
export function watch(page, errors = []) {
  page.on('pageerror', error => errors.push(error.message))
  page.on('response', response => { if (response.status() >= 400) errors.push(`${response.status()} ${response.url()}`) })
  return errors
}

/** Moves a slider the way a reader does. */
export const setValue = (page, selector, value) => page.locator(selector).evaluate((element, next) => {
  element.value = next
  element.dispatchEvent(new Event('input', { bubbles: true }))
}, value)

/** True when nothing is wider than the window. */
export const fits = page => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)

/** Scrolls to an element, waits until the page has been drawn there and clicks it. A video that was in
    the way before the scroll can catch the click otherwise, because it is a page of its own. */
export async function press(page, target) {
  const element = typeof target === 'string' ? page.locator(target) : target
  await element.scrollIntoViewIfNeeded()
  await page.evaluate(() => new Promise(done => {
    let last = scrollY, same = 0
    const look = () => {
      same = scrollY === last ? same + 1 : 0
      last = scrollY
      if (same > 5) done()
      else requestAnimationFrame(look)
    }
    requestAnimationFrame(look)
  }))
  await element.click()
}

/** Saves a review picture when SCREENSHOTS is set. */
export async function picture(page, name) {
  if (!process.env.SCREENSHOTS) return
  mkdirSync('test-results', { recursive: true })
  await page.screenshot({ path: `test-results/${name}.png` })
}
