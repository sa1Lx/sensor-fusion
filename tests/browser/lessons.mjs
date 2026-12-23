// Lessons and navigation at the widths given on the command line: layout,
// resources, videos, equations, the experiments, search, the sidebar and both
// directions between the days.
//
//   node tests/browser/lessons.mjs 1440 390

import assert from 'node:assert/strict'
import { presets, simulate } from '../../content/day-01/media/model.js'
import { days, fits, part, picture, press, setValue, watch } from './shared.mjs'

const widths = process.argv.slice(2).map(Number)
assert(widths.length > 0, 'give at least one width')
const runs = presets.map(([, ...values]) => simulate(values))

await part(`Lessons at ${widths.join(' and ')}`, async ({ browser, base }) => {
  const page = await browser.newPage()
  // Verify player creation and chapter URLs without requiring streaming in tests.
  await page.route('https://www.youtube-nocookie.com/**', route => route.fulfill({ contentType: 'text/html', body: '<html></html>' }))
  page.setDefaultTimeout(10000)
  const errors = watch(page)
  const set = (selector, value) => setValue(page, selector, value)

  async function checkLayout(name, width) {
    await page.evaluate(() => document.fonts.ready)
    assert(await fits(page), `${name} overflows at ${width}`)
    await picture(page, `${name}-${width}`)
  }
  const openMenu = async width => { if (width < 961) await page.click('#menu') }
  const show = selector => page.locator(selector).first().evaluate(element => element.scrollIntoView({ block: 'start' }))

  async function checkDay3(width) {
    await page.locator('.pages a[href="../day-03/"]').click()
    await page.waitForURL(base + 'day-03/')
    assert.equal(await page.textContent('article h1'), 'IMU Characterisation and Data Acquisition')
    assert.equal(await page.locator('.resource').count(), 12)
    assert.equal(await page.locator('.check').count(), 18)
    assert.equal(await page.locator('.answer:not(.references):not([open])').count(), 10)
    assert.equal(await page.locator('.katex-display').count(), 9)
    assert.equal(await page.locator('.katex-error').count(), 0)
    await page.evaluate(() => Promise.all([...document.images].map(image => image.decode())))
    assert(await page.evaluate(() => [...document.querySelectorAll('article a[href^="#"], .topics a[href*="day-03/"]')].every(link => document.getElementById(link.hash.slice(1)))))
    await checkLayout('day3', width)
    await openMenu(width)
    await page.locator('.topics a[href*="day-03/#02-integration-drift"]').click()
    await page.waitForURL('**/#02-integration-drift')
    await page.locator('.references summary').first().click()
    await page.locator('.answer:not(.references) summary').first().click()
    for (const [selector, name] of [['#stage-1', 'reading'], ['.sheet', 'table'], ['#drift-demo', 'drift'], ['.frames', 'axes'], ['#lab-deliverables', 'checklist']]) {
      await show(selector)
      await checkLayout('day3-' + name, width)
    }
    assert(await page.evaluate(() => [...document.querySelectorAll('.katex-display,article table')].every(element => element.scrollWidth <= element.clientWidth + 1)), 'Day 03 math or table overflow at ' + width)
    async function errorsAt(t, v, d) {
      await set('#duration', t)
      assert.equal(await page.textContent('#final-v'), v + ' m/s')
      assert.equal(await page.textContent('#final-x'), d + ' m')
      assert(await page.evaluate(() => [...document.querySelectorAll('#drift-demo .trace')].every(path =>
        !/NaN|Infinity/.test(path.getAttribute('d')) && path.getTotalLength() > 0)))
    }
    for (const [t, v, d] of [[10, 0.1, 0.5], [30, 0.3, 4.5], [60, 0.6, 18], [120, 1.2, 72], [300, 3, 450]]) await errorsAt(t, v, d)
    await set('#bias', -0.05)
    await errorsAt(600, -30, -9000)
    await page.click('#zero-bias')
    await errorsAt(60, 0, 0)
    await page.click('#drift-reset')
    assert.equal(await page.inputValue('#duration'), '300')
    assert.equal(await page.textContent('#final-x'), '450 m')
    await page.locator('.check input').first().check()
    await page.reload()
    assert(await page.locator('.check input').first().isChecked())
    await page.locator('.check input').first().uncheck()
    await page.locator('.pages a[href="../day-02/"]').click()
    await page.waitForURL(base + 'day-02/')
  }

  async function checkDay2(width) {
    assert.equal(await page.textContent('article h1'), 'Understanding the Kalman Filter')
    assert.equal(await page.locator('.resource').count(), 4)
    assert.equal(await page.locator('.featured .player').getAttribute('data-video'), 'VFXf1lIZ3p8')
    assert.equal(await page.locator('#velocity-lab, iframe, .katex-error').count(), 0)
    assert.equal(await page.locator('.answer:not(.solution):not([open])').count(), 9)
    assert.equal(await page.locator('.katex-display').count(), 6)
    assert.equal(await page.locator('article table').count(), 4)
    assert.match(await page.innerText('.study-plan'), /15:19/)
    await openMenu(width)
    await page.locator('.topics a[href*="day-02/#sensor-inputs"]').click()
    await page.waitForURL('**/day-02/#sensor-inputs')
    await page.locator('.resource input').first().check()
    await page.reload()
    assert.equal(await page.locator('#study-progress').getAttribute('value'), '1')
    await page.locator('.resource input').first().uncheck()
    assert(await page.evaluate(() => [...document.querySelectorAll('article a[href^="#"], .topics a[href*="day-02/"]')].every(link => document.querySelector(link.hash))))
    await checkLayout('day2', width)
    await page.locator('.player button').first().click()
    assert.match(await page.locator('iframe').getAttribute('src'), /embed\/ul3u2yLPwU0/)
    await press(page, '.featured .player button')
    assert.equal(await page.locator('iframe').count(), 1)
    assert.match(await page.locator('iframe').getAttribute('src'), /embed\/VFXf1lIZ3p8/)
    await page.locator('.featured .close-player').click()
    await page.locator('.solution summary').click()
    assert.match(await page.innerText('.solution'), /11\.5 m\/s/)
    await page.locator('.answer:not(.solution) summary').first().click()
    await page.evaluate(() => document.fonts.ready)
    assert(await page.evaluate(() => [...document.querySelectorAll('.katex-display,article table,article td')].every(element => element.scrollWidth <= element.clientWidth + 1)), 'Day 02 math or table overflow at ' + width)
    for (const id of ['stage-2', 'from-intuition-to-mathematics', 'prediction-and-correction', 'one-worked-example', 'sensor-inputs', 'try-one-braking-step']) {
      await show('#' + id)
      await checkLayout('day2-' + id, width)
    }
  }

  async function checkDay1(width) {
    await checkLayout('day1', width)
    assert(await page.evaluate(() => [...document.querySelectorAll('.katex-display')].every(element => element.scrollWidth <= element.clientWidth + 1)))
    assert.equal(await page.locator('.katex-display').count(), 3)
    assert.equal(await page.locator('.resource').count(), 9)
    assert.equal(await page.locator('article .stage').count(), 7)
    assert.equal(await page.locator('.answer:not([open])').count(), 10)
    assert.equal(await page.locator('iframe').count(), 0)
    assert.match(await page.innerText('.study-plan'), /44:38/)
    for (const [target, name] of [['#stage-3', 'featured'], ['#velocity-lab', 'lab'], ['.answer', 'answers']]) {
      const element = page.locator(target).first()
      await element.evaluate(node => node.scrollIntoView())
      if (name === 'answers') await element.locator('summary').click()
      if (name === 'featured') await element.locator('img').evaluate(image => image.decode())
      await checkLayout('day1-' + name, width)
    }
    assert.equal(await page.locator('.answer[open]').count(), 1)
    assert.equal(await page.locator('#velocity-lab polyline').count(), 4)
    for (const toggle of await page.locator('.legend input').all()) {
      await toggle.uncheck()
      assert.equal(await page.locator('#velocity-lab polyline').count(), 3)
      await toggle.check()
    }
    for (let i = 0; i < 6; i++) await page.selectOption('#scenario', String(i))
    for (const field of await page.locator('.param input').all()) await field.press('Home')
    assert.equal(await page.textContent('#gain'), '0.0000')
    await page.click('#reset')
    assert.equal(await page.inputValue('#scenario'), '5')
    assert.equal(await page.innerText('#error-v'), runs[5].rmse.v.toFixed(2) + ' m/s')
    await page.locator('#cursor').press('Home')
    assert.equal(await page.textContent('.time output'), '0.02 s')
    await page.locator('.player button').first().click()
    assert.match(await page.locator('iframe').getAttribute('src'), /youtube-nocookie\.com\/embed\/6qV3YjFppuc/)
    for (const [i, t] of [0, 270, 337, 434].entries()) {
      await press(page, page.locator('.chapters a').nth(i))
      assert.equal(await page.locator('iframe').count(), 1)
      assert.match(await page.locator('iframe').getAttribute('src'), new RegExp('IFeCIbljreY.*start=' + t + '&'))
    }
    await page.click('.featured .close-player')
    assert.equal(await page.locator('iframe').count(), 0)
    assert.match(await page.innerText('.site-footer'), /Authored by Sailesh/)
    assert.equal(await page.locator('article').getByText('Sailesh', { exact: false }).count(), 0)
    assert(await page.evaluate(() => [...document.querySelectorAll('.topics a[href*="day-01"],article a[href^="#"]')].every(link => document.querySelector(link.hash))))
    await openMenu(width)
    await page.locator('.topics a[href*="day-01/#resources"]').click()
    await page.waitForURL('**/#resources')
    await checkLayout('day1-resources', width)
  }

  for (const width of widths) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto(base)
    assert.equal(await page.locator('.lesson').count(), days.length)
    // Follow both directions between the lessons and check the entry points.
    await page.locator('.lesson[data-day="day-01"]').click()
    await page.waitForURL(base + 'day-01/')
    await page.locator('.pages a[href="../day-02/"]').click()
    await page.waitForURL(base + 'day-02/')
    await checkDay3(width)
    await checkDay2(width)
    await page.locator('.pages a[href="../day-01/"]').click()
    await page.waitForURL(base + 'day-01/')
    await page.locator('.brand').click()
    await page.waitForURL(base)
    await page.locator('.lesson[data-day="day-02"]').click()
    await page.waitForURL(base + 'day-02/')
    await page.locator('article a[href="../day-01/#why-do-we-need-sensor-fusion"]').click()
    await page.waitForURL('**/day-01/#why-do-we-need-sensor-fusion')
    assert.equal(await page.locator('#velocity-lab polyline').count(), 4)

    // The planned sensors on the homepage lead to their sections in Day 01.
    await page.goto(base)
    const targets = await page.locator('.sensors a').evaluateAll(links => links.map(link => link.getAttribute('href').split('#')[1]))
    assert.deepEqual([...targets].sort(), ['imu', 'load-cell', 'suspension-travel', 'wheel-speed'])
    assert.equal((await page.textContent('.brand')).trim(), 'Sensor Fusion')
    // The author credit is discreet: once, in the footer, and nowhere else on the page.
    assert.equal(await page.getByText('Sailesh', { exact: false }).count(), 1)
    assert.match(await page.innerText('.site-footer'), /Authored by Sailesh/)
    await page.locator('.lesson').first().click()
    await page.waitForURL(base + 'day-01/')
    assert(await page.evaluate(ids => ids.every(id => document.getElementById(id)), targets))
    await checkDay1(width)

    // The first day links back to the overview, and the search finds a section of a lesson.
    await page.click('.pages a')
    await page.waitForURL(base)
    await page.click('#search')
    await page.fill('input[type=search]', 'mathematical intuition')
    await page.keyboard.press('Enter')
    await page.waitForURL('**/#mathematical-intuition')
    await page.locator('#sigma').focus()
    await page.locator('#sigma').evaluate(element => element.scrollIntoView({ block: 'center' }))
    await checkLayout('day1-math', width)
    await page.keyboard.press('Home')
    assert.equal(await page.textContent('#estimate'), '23.20 m/s')
    // The sidebar follows the reader and can be put away on a desktop.
    if (width >= 961) {
      assert(await page.locator('.topics a.active, .topics a[aria-current]').count() > 0, 'no section is highlighted')
      await page.click('#menu')
      await page.waitForFunction(() => document.querySelector('#sidebar').getBoundingClientRect().right <= 1)
      assert.equal(await page.getAttribute('#menu', 'aria-expanded'), 'false')
      await page.reload()
      assert(await page.evaluate(() => document.body.classList.contains('nav-collapsed')), 'sidebar state was not remembered')
      await page.click('#menu')
    } else {
      // The keyboard stays with the open menu. Escape closes it and gives the focus back.
      await page.click('#menu')
      assert(await page.evaluate(() => document.querySelector('#main').inert), 'the page behind the open menu can be reached')
      await page.locator('#sidebar .home').focus()
      await page.keyboard.press('Escape')
      assert.equal(await page.getAttribute('#menu', 'aria-expanded'), 'false')
      assert(!await page.evaluate(() => document.querySelector('#main').inert), 'the page stays locked after the menu has closed')
      assert.equal(await page.evaluate(() => document.activeElement.id), 'menu')
    }
    // The colour that a phone paints around the page goes with the theme.
    const tint = () => page.getAttribute('meta[name=theme-color]', 'content')
    const header = () => page.evaluate(() => '#' + getComputedStyle(document.querySelector('.bar')).backgroundColor.match(/\d+/g).slice(0, 3).map(part => Number(part).toString(16).padStart(2, '0')).join(''))
    assert.equal(await tint(), await header())
    await page.click('#theme')
    assert(await page.evaluate(() => document.documentElement.classList.contains('light')))
    assert.equal(await tint(), await header())
    await checkLayout('day1-light', width)
    await page.reload()
    assert.equal(await tint(), await header(), 'the page colour is wrong after a reload in the light theme')
    await page.click('#theme')
  }

  // Progress is stored under the original keys and shows on the homepage.
  await page.locator('[data-question]').first().check()
  await page.click('#complete')
  await page.reload()
  assert(await page.locator('[data-question]').first().isChecked())
  assert.equal(await page.locator('#study-progress').getAttribute('value'), '1')
  assert.equal(await page.locator('.progress progress').getAttribute('value'), '1')
  assert.equal(await page.evaluate(() => localStorage.getItem('fusion:day-01')), 'true')
  const question = await page.locator('[data-question]').first().getAttribute('data-question')
  assert.match(question, /^day-01-/)
  assert.equal(await page.evaluate(key => localStorage.getItem('fusion:' + key), question), 'true')
  await page.goto(base)
  assert.match(await page.textContent('#path-count'), /1.*3/s)
  assert(await page.locator('.lesson[data-day="day-01"]').evaluate(row => row.classList.contains('done')))
  assert.equal(await page.innerText('#resume'), 'Continue Day 02')
  assert.match(await page.locator('#resume').getAttribute('href'), /day-02\/$/)
  assert.deepEqual(errors, [])
})
