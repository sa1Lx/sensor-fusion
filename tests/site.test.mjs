// Browser checks against the production build in dist/.
// Run through `npm test`, which builds first. Needs Google Chrome
// (set BROWSER_CHANNEL to use another installed Chromium browser).

import assert from 'node:assert/strict'
import { once } from 'node:events'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { preview } from '../serve.mjs'
import { basePath } from '../site.config.mjs'
import { presets, simulate } from '../content/day-01/media/model.js'

const channel = process.env.BROWSER_CHANNEL || 'chrome'
const runs = presets.map(([, ...values]) => simulate(values))
const server = preview(0)
await once(server, 'listening')
const origin = `http://127.0.0.1:${server.address().port}`
const base = origin + basePath
// Software WebGL, so the 3D scene also runs on machines without a GPU.
const browser = await chromium.launch({ channel, args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-gpu'] })

function watch(page, errors) {
  page.on('pageerror', error => errors.push(error.message))
  page.on('response', response => { if (response.status() >= 400) errors.push(`${response.status()} ${response.url()}`) })
}

try {
  // ---------- Static output ----------
  const html = name => readFileSync(`dist/${name}`, 'utf8')
  const home = html('index.html')
  const days = readdirSync('content').filter(name => /^day-\d\d$/.test(name)).sort()
  assert.match(home, /<link rel="canonical" href="https?:\/\/[^"]+\/">/)
  assert.match(home, /<meta name="description" content="[^"]{60,}">/)
  assert.match(home, /"@type":"WebSite"/)
  // Advertising is off: no ad markup, no publisher script and no reserved space anywhere.
  for (const file of ['index.html', ...days.map(day => `${day}/index.html`)]) {
    const text = html(file)
    assert.doesNotMatch(text, /adsbygoogle|googlesyndication|class="ad[ "]/, `${file} contains ad markup`)
    assert.doesNotMatch(text, /—/, `${file} contains an em dash`)
    assert.equal((text.match(/<h1[ >]/g) || []).length, 1, `${file} needs exactly one h1`)
    assert.match(text, /<meta property="og:image" content="[^"]+\.png">/)
    // The author is credited once, in the footer, and not in metadata.
    assert.equal(text.split('Sailesh').length - 1, 1, `${file} names the author outside the footer`)
  }
  const titles = new Set(['index.html', ...days.map(day => `${day}/index.html`)].map(file => html(file).match(/<title>(.*?)<\/title>/)[1]))
  assert.equal(titles.size, days.length + 1, 'page titles must be unique')
  for (const day of days) {
    assert.match(html('sitemap.xml'), new RegExp(`<loc>[^<]+/${day}/</loc>`))
    assert(existsSync(`dist/og/${day}.png`), `missing social image for ${day}. Run "npm run build", then "npm run assets og", then build again.`)
    assert.match(html(`${day}/index.html`), /"@type":\["TechArticle","LearningResource"\]|"@type":"TechArticle"/)
    // Lesson pages must stay light: the 3D engine and the scroll controller belong to the homepage only.
    assert.doesNotMatch(html(`${day}/index.html`), /_astro\/(scene|story)\.[\w-]+\.js/, `${day} references the 3D bundle`)
  }
  assert.match(html('robots.txt'), /Sitemap: https?:\/\/\S+\/sitemap\.xml/)
  for (const file of ['favicon.svg', 'favicon-32.png', 'apple-touch-icon.png', 'og/home.png', 'search.json']) assert(existsSync(`dist/${file}`), `missing ${file}`)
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
  console.log('Metadata, sitemap, social images, the 404 page and disabled advertising passed.')

  // ---------- Lessons and navigation, at every supported width ----------
  const page = await browser.newPage()
  // Verify player creation and chapter URLs without requiring streaming in tests.
  await page.route('https://www.youtube-nocookie.com/**', route => route.fulfill({ contentType: 'text/html', body: '<html></html>' }))
  page.setDefaultTimeout(8000)
  const errors = []
  watch(page, errors)

  async function checkLayout(name, width) {
    await page.evaluate(() => document.fonts.ready)
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${name} overflows at ${width}`)
    if (process.env.SCREENSHOTS) await page.screenshot({ path: `test-results/${name}${width}.png` })
  }
  const set = (selector, value) => page.locator(selector).evaluate((element, next) => {
    element.value = next
    element.dispatchEvent(new Event('input', { bubbles: true }))
  }, value)
  const openMenu = async width => { if (width < 961) await page.click('#menu') }

  async function checkLab(width) {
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
    await checkLayout('lab3-', width)
    await openMenu(width)
    await page.locator('.topics a[href*="day-03/#02-integration-drift"]').click()
    await page.waitForURL('**/#02-integration-drift')
    await page.locator('.references summary').first().click()
    await page.locator('.answer:not(.references) summary').first().click()
    for (const [selector, name] of [['#stage-1', 'reading'], ['.sheet', 'table'], ['#drift-demo', 'drift'], ['.frames', 'axes'], ['#lab-deliverables', 'checklist']]) {
      await page.locator(selector).evaluate(element => element.scrollIntoView({ block: 'start' }))
      await checkLayout('lab3-' + name, width)
    }
    assert(await page.evaluate(() => [...document.querySelectorAll('.katex-display,article table')].every(element => element.scrollWidth <= element.clientWidth + 1)), 'Lab math/table overflow at ' + width)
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

  for (const width of [1920, 1440, 1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto(base)
    await checkLayout('home', width)
    assert.equal(await page.locator('h1').innerText(), 'Sensor\nFusion.')
    assert.equal(await page.locator('.lesson').count(), days.length)
    assert.equal(await page.locator('.lesson[data-day="day-03"]').count(), 1)
    for (const selector of ['#measurements', '#inside', '#signal', '#estimate', '#drift', '#path', '.sensor-map', '.site-footer']) {
      await page.locator(selector).evaluate(element => element.scrollIntoView({ block: 'start' }))
      await checkLayout('home-' + selector.slice(1), width)
    }
    // Follow both directions between the lessons and check the entry points.
    await page.locator('.lesson[data-day="day-01"]').click()
    await page.waitForURL(base + 'day-01/')
    await page.locator('.pages a[href="../day-02/"]').click()
    await page.waitForURL(base + 'day-02/')
    await checkLab(width)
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
    await page.locator('.featured .player button').click()
    assert.equal(await page.locator('iframe').count(), 1)
    assert.match(await page.locator('iframe').getAttribute('src'), /embed\/VFXf1lIZ3p8/)
    await page.locator('.featured .close-player').click()
    await page.locator('.solution summary').click()
    assert.match(await page.innerText('.solution'), /11\.5 m\/s/)
    await page.locator('.answer:not(.solution) summary').first().click()
    await page.evaluate(() => document.fonts.ready)
    assert(await page.evaluate(() => [...document.querySelectorAll('.katex-display,article table,article td')].every(element => element.scrollWidth <= element.clientWidth + 1)), 'Day 02 math or table overflow at ' + width)
    for (const id of ['stage-2', 'from-intuition-to-mathematics', 'prediction-and-correction', 'one-worked-example', 'sensor-inputs', 'try-one-braking-step']) {
      await page.locator('#' + id).evaluate(element => element.scrollIntoView())
      await checkLayout('day2-' + id, width)
    }
    await page.locator('.pages a[href="../day-01/"]').click()
    await page.waitForURL(base + 'day-01/')
    await page.locator('.brand').click()
    await page.waitForURL(base)
    await page.locator('.lesson[data-day="day-02"]').click()
    await page.waitForURL(base + 'day-02/')
    await page.locator('article a[href="../day-01/#why-do-we-need-sensor-fusion"]').click()
    await page.waitForURL('**/day-01/#why-do-we-need-sensor-fusion')
    assert.equal(await page.locator('#velocity-lab polyline').count(), 4)
    await page.goto(base)
    const targets = await page.locator('.drawing a').evaluateAll(links => links.map(link => link.getAttribute('href').split('#')[1]))
    assert.deepEqual(targets, ['wheel-speed', 'load-cell', 'imu', 'suspension-travel'])
    assert.deepEqual(await page.locator('.sensors a').allTextContents(), ['Wheel speed sensor', 'Load cell', 'IMU', 'Suspension potentiometers'])
    assert.equal((await page.textContent('.brand')).trim(), 'Sensor Fusion')
    // The author credit is discreet: once, in the footer, and nowhere else on the page.
    assert.equal(await page.getByText('Sailesh', { exact: false }).count(), 1)
    assert.match(await page.innerText('.site-footer'), /Authored by Sailesh/)
    await page.locator('.lesson').first().click()
    await page.waitForURL(base + 'day-01/')
    await checkLayout('lesson', width)
    assert(await page.evaluate(ids => ids.every(id => document.getElementById(id)), targets))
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
      await checkLayout(name, width)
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
      await page.locator('.chapters a').nth(i).click()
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
    await checkLayout('resources', width)
    await page.click('.pages a')
    await page.waitForURL(base)
    // The sensor list under the 3D car is a set of real links at every width.
    await page.locator('.sensors a').first().click()
    await page.waitForURL('**/day-01/#wheel-speed')
    await page.click('#search')
    await page.fill('input[type=search]', 'mathematical intuition')
    await page.keyboard.press('Enter')
    await page.waitForURL('**/#mathematical-intuition')
    await page.locator('#sigma').focus()
    await page.locator('#sigma').evaluate(element => element.scrollIntoView({ block: 'center' }))
    await checkLayout('math', width)
    await page.keyboard.press('Home')
    assert.equal(await page.textContent('#estimate'), '23.20 m/s')
    // The sidebar follows the reader and can be put away on a desktop.
    if (width >= 961) {
      assert.equal(await page.locator('.topics a.active, .topics a[aria-current]').count() > 0, true, 'no section is highlighted')
      await page.click('#menu')
      await page.waitForFunction(() => document.querySelector('#sidebar').getBoundingClientRect().right <= 1)
      assert.equal(await page.getAttribute('#menu', 'aria-expanded'), 'false')
      await page.reload()
      assert(await page.evaluate(() => document.body.classList.contains('nav-collapsed')), 'sidebar state was not remembered')
      await page.click('#menu')
    }
    await page.click('#theme')
    assert(await page.evaluate(() => document.documentElement.classList.contains('light')))
    await checkLayout('light', width)
    await page.click('#theme')
  }

  // ---------- Progress: stored under the original keys, reflected on the homepage ----------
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
  assert.equal(await page.textContent('#path-count'), '1 / 3')
  assert(await page.locator('.lesson[data-day="day-01"]').evaluate(row => row.classList.contains('done')))
  assert.equal(await page.innerText('#resume'), 'Continue Day 02')
  assert.match(await page.locator('#resume').getAttribute('href'), /day-02\/$/)
  assert.deepEqual(errors, [])
  console.log('Navigation, resources, equations, controls, progress and layouts passed.')

  // ---------- Homepage: the 3D sensor, the scroll story and the drift exhibit ----------
  await page.setViewportSize({ width: 1440, height: 900 })
  const requests = []
  page.on('request', request => requests.push(request.url()))
  await page.goto(base)
  await page.waitForSelector('.stage.ready', { timeout: 30000 })
  assert(requests.some(url => /scene\.[\w-]+\.js$/.test(url)), '3D bundle was not requested on the homepage')
  const reading = id => page.textContent('#' + id)
  assert.deepEqual([await reading('hud-yaw'), await reading('hud-pitch'), await reading('hud-roll')], ['0.0°', '0.0°', '0.0°'])
  // Five keyboard steps of 6 degrees about the world vertical are exactly 30 degrees of yaw.
  await page.focus('#imu')
  for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowRight')
  await page.waitForFunction(() => document.querySelector('#hud-yaw').textContent === '30.0°')
  assert.deepEqual([await reading('hud-pitch'), await reading('hud-roll')], ['0.0°', '0.0°'])
  // Tilting spreads gravity across the axes, and the three components still add up to g.
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Shift+ArrowRight')
  await page.click('#hud-gravity')
  await page.waitForFunction(() => Math.abs(Number(document.querySelector('#hud-fz').textContent)) < 9.8)
  const force = await page.evaluate(() => ['hud-fx', 'hud-fy', 'hud-fz'].map(id => Number(document.getElementById(id).textContent.replace('−', '-'))))
  assert(Math.abs(Math.hypot(...force) - 9.80665) < 0.02, `specific force ${force} is not g`)
  assert(force[0] !== 0 && force[1] !== 0)
  await page.click('#hud-reset')
  await page.waitForFunction(() => ['hud-yaw', 'hud-pitch', 'hud-roll'].every(id => document.getElementById(id).textContent === '0.0°'))
  assert.equal(await reading('hud-fz'), '9.81')
  assert.equal(await page.getAttribute('#hud-gravity', 'aria-pressed'), 'true')
  await page.click('#hud-axes')
  assert.equal(await page.getAttribute('#hud-axes', 'aria-pressed'), 'true')
  // Scrolling is native: the story never traps the wheel, and the scene index follows.
  await page.locator('#inside').evaluate(element => element.scrollIntoView({ block: 'center' }))
  await page.waitForFunction(() => document.querySelector('#rail a.on')?.getAttribute('href') === '#inside')
  await page.waitForFunction(() => Number(getComputedStyle(document.querySelector('.stage-labels .part')).opacity) > 0.9)
  assert.equal(await page.locator('.stage-labels .part').count(), 6)
  await page.locator('#estimate').evaluate(element => element.scrollIntoView({ block: 'end' }))
  await page.waitForFunction(() => document.querySelector('#rail a.on')?.getAttribute('href') === '#estimate')
  assert.equal(await page.innerText('.scores .v dd'), simulate([0.6, 0.5, 1.2, 0, 0, 0.001, 1]).rmse.v.toFixed(2) + ' m/s')

  // The drift exhibit: 450 m after 300 s at 0.01 m/s², and the same equations at other settings.
  await page.locator('#drift').evaluate(element => element.scrollIntoView({ block: 'start' }))
  assert.match(await page.innerText('#drift-title'), /450 metres\.\s*Without moving\./)
  const driftAt = async (t, v, x) => {
    await set('#rig-time', t)
    assert.equal(await reading('rig-v'), v + ' m/s')
    assert.equal(await reading('rig-x'), x + ' m')
  }
  for (const [t, v, x] of [[0, '0.00', '0.0'], [10, '0.10', '0.5'], [60, '0.60', '18.0'], [120, '1.20', '72.0'], [300, '3.00', '450.0']]) await driftAt(t, v, x)
  await set('#rig-bias', 0.05)
  await driftAt(300, '15.00', '2250.0')
  await set('#rig-bias', -0.02)
  await driftAt(100, '−2.00', '−100.0')
  await set('#rig-bias', 0)
  await driftAt(300, '0.00', '0.0')
  await page.click('#rig-reset')
  assert.equal(await page.inputValue('#rig-bias'), '0.01')
  assert.equal(await reading('rig-x'), '450.0 m')
  await page.uncheck('#rig-compare')
  assert.equal(await page.locator('#rig-svg .ref').count(), 0)
  await page.check('#rig-compare')
  assert.equal(await page.locator('#rig-svg .ref').count(), 1)
  await page.click('#rig-play')
  await page.waitForFunction(() => document.querySelector('#rig-play').classList.contains('playing'))
  await page.waitForFunction(() => document.querySelector('#rig-x').textContent === '450.0 m' && !document.querySelector('#rig-play').classList.contains('playing'), null, { timeout: 15000 })
  assert.match(await page.locator('.drift a.button').getAttribute('href'), /day-03\/#/)
  // The diffusion exhibit: the spread of the cloud follows the equation, and a bias moves the whole cloud.
  await page.locator('#diffusion').evaluate(element => element.scrollIntoView({ block: 'center' }))
  await page.waitForSelector('#cloud-stage.live', { timeout: 30000 })
  const metres = async id => Number((await reading(id)).replace('−', '-').replace(' m', ''))
  await set('#cloud-time', 300)
  const [analytic, measured] = [await metres('cloud-sigma'), await metres('cloud-measured')]
  assert(analytic > 0 && Math.abs(measured - analytic) / analytic < 0.1, `cloud spread ${measured} m is not close to ${analytic} m`)
  assert.equal(await metres('cloud-shift'), 0)
  await page.check('#cloud-bias')
  assert.equal(await metres('cloud-shift'), 450)
  await set('#cloud-time', 0)
  assert.equal(await metres('cloud-sigma'), 0)
  await page.click('#cloud-reset')
  assert.equal(await page.isChecked('#cloud-bias'), false)
  // The planned sensors sit on a 3D car. A hotspot opens its caption and links to the lesson.
  await page.locator('.sensor-map').evaluate(element => element.scrollIntoView({ block: 'center' }))
  await page.waitForSelector('.sensor-map.ready', { timeout: 30000 })
  assert.equal(await page.locator('.sensor-map .sensors a').count(), 4)
  assert.equal(await page.locator('.car-labels button').count(), 4)
  await page.locator('.car-labels button').first().evaluate(button => button.click())
  await page.waitForSelector('.car-panel:not([hidden])')
  assert.match(await page.locator('.car-panel a').getAttribute('href'), /day-01\/#/)
  assert((await page.innerText('.car-panel p')).length > 20, 'the sensor caption is empty')
  assert.equal(await page.getAttribute('.car-xray', 'aria-pressed'), 'true')
  assert.match(await page.innerText('.sensor-map figcaption'), /Positions are illustrative/)
  // Search works from the homepage with the fetched index.
  await page.keyboard.press('Control+k')
  await page.fill('input[type=search]', 'covariance')
  await page.waitForSelector('#results a')
  await page.keyboard.press('Escape')
  assert.equal(await page.evaluate(() => document.querySelector('#finder').open), false, 'one Escape closes the search')
  // Sound is off until the reader asks for it, and the choice is remembered.
  assert.equal(await page.getAttribute('#sound', 'aria-pressed'), 'false')
  assert.equal(await page.evaluate(() => localStorage.getItem('fusion:sound')), null)
  await page.click('#sound')
  assert.equal(await page.getAttribute('#sound', 'aria-pressed'), 'true')
  assert.equal(await page.evaluate(() => localStorage.getItem('fusion:sound')), 'on')
  await page.click('#sound')
  assert.equal(await page.getAttribute('#sound', 'aria-pressed'), 'false')
  assert.equal(await page.evaluate(() => localStorage.getItem('fusion:sound')), 'off')
  // The molecular field is running with atoms to simulate, and the page has its lit surface.
  await page.waitForSelector('canvas.field[data-state="running"]', { state: 'attached' })
  assert(Number(await page.getAttribute('canvas.field', 'data-atoms')) > 100, 'the field has no atoms')
  assert.equal(await page.evaluate(() => document.documentElement.classList.contains('atmos-on')), true)
  // A heading drawn with particles always ends as plain readable text.
  await page.evaluate(() => scrollTo(0, 0))
  await page.waitForFunction(() => {
    const title = document.querySelector('.hero-title')
    return !title.classList.contains('pt-wait') && Number(getComputedStyle(title).opacity) > 0.9
  }, null, { timeout: 10000 })
  // The cursor layer follows the mouse. The system pointer stays visible under it.
  await page.mouse.move(700, 400)
  await page.mouse.move(730, 430, { steps: 5 })
  await page.waitForSelector('.cursor.on', { state: 'attached' })
  assert.notEqual(await page.evaluate(() => getComputedStyle(document.documentElement).cursor), 'none')
  assert.notEqual(await page.evaluate(() => getComputedStyle(document.body).cursor), 'none')
  assert.deepEqual(errors, [])
  await page.close()
  console.log('3D orientation, scroll story, drift exhibit, sound, cursor and search passed.')

  // ---------- Lessons open with a 3D scene and keep the plain figure underneath ----------
  const opener = await browser.newPage()
  const openerErrors = []
  watch(opener, openerErrors)
  let openers = 0
  for (const width of [1440, 390]) {
    await opener.setViewportSize({ width, height: 844 })
    for (const day of days) {
      await opener.goto(base + day + '/')
      if (!(await opener.locator('.lesson-figure.staged').count())) continue
      openers++
      // The stage has its size before the scene arrives, so the text below it does not move.
      const before = await opener.locator('.lesson-stage').boundingBox()
      await opener.waitForSelector('.lesson-figure.has-scene .lesson-scene canvas', { timeout: 30000 })
      const after = await opener.locator('.lesson-stage').boundingBox()
      assert.deepEqual([after.width, after.height].map(Math.round), [before.width, before.height].map(Math.round), `${day} stage changed size at ${width}`)
      const canvas = opener.locator('.lesson-scene canvas').first()
      assert.equal(await canvas.getAttribute('role'), 'img', `${day} scene canvas has no role`)
      assert((await canvas.getAttribute('aria-label') || '').length > 30, `${day} scene has no description`)
      await opener.waitForFunction(() => getComputedStyle(document.querySelector('.lesson-stage > .fig')).visibility === 'hidden')
      assert(await opener.locator('.lesson-figure figcaption').isVisible(), `${day} lost its caption`)
      assert.equal(await opener.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `${day} overflows at ${width} with its scene`)
    }
  }
  assert(openers >= 6, 'the three lessons should each open with a scene at both widths')
  assert.deepEqual(openerErrors, [])
  await opener.close()
  console.log('Lesson scenes passed.')

  // ---------- A missing address gets the site's own 404 page, usable at any depth ----------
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
    assert.equal(await lost.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `404 page overflows at ${width}`)
    assert.equal(await lost.locator('main .pages a').count(), days.length + 1)
    await lost.keyboard.press('Control+k')
    await lost.fill('input[type=search]', 'bias')
    await lost.waitForSelector('#results a')
    await lost.keyboard.press('Escape')
    assert.equal(await lost.evaluate(() => document.querySelector('#finder').open), false, 'one Escape closes the search')
    await lost.locator('main .pages a').nth(1).click()
    await lost.waitForURL(base + 'day-01/')
    assert.equal(await lost.textContent('article h1'), 'Introduction to Sensor Fusion')
  }
  assert.deepEqual(lostErrors, [])
  await lost.close()
  console.log('The 404 page passed.')

  // ---------- Reduced motion: same content, no travel ----------
  const calm = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' })
  const still = await calm.newPage()
  const calmErrors = []
  watch(still, calmErrors)
  await still.goto(base)
  await still.waitForSelector('.stage.ready', { timeout: 30000 })
  assert.equal(await still.textContent('#rig-x'), '450.0 m')
  await still.locator('#signal').evaluate(element => element.scrollIntoView({ block: 'center' }))
  await still.waitForFunction(() => document.querySelector('#rail a.on')?.getAttribute('href') === '#signal')
  await still.click('#rig-play')
  assert.equal(await still.textContent('#rig-x'), '450.0 m')
  assert.equal(await still.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
  // The animated cursor is left out when reduced motion is requested.
  await still.mouse.move(600, 400)
  await still.mouse.move(640, 430, { steps: 4 })
  assert.equal(await still.locator('.cursor').count(), 0)
  // So are the particle field and the particle headings.
  assert.equal(await still.locator('canvas.field').count(), 0)
  assert.equal(await still.locator('canvas.particle-text').count(), 0)
  assert.equal(await still.evaluate(() => Number(getComputedStyle(document.querySelector('.hero-title')).opacity)), 1)
  // A lesson scene still appears, as a composed still.
  for (const day of days) {
    await still.goto(base + day + '/')
    await still.waitForSelector('.lesson-figure.has-scene .lesson-scene canvas', { timeout: 30000 })
  }
  assert.deepEqual(calmErrors, [])
  await calm.close()
} finally {
  await browser.close()
}

// ---------- No WebGL: the page still works, with a still image and a plain explanation ----------
const plain = await chromium.launch({ channel, args: ['--disable-gpu', '--disable-3d-apis'] })
try {
  for (const width of [1440, 390]) {
    const page = await plain.newPage({ viewport: { width, height: 844 } })
    const errors = []
    watch(page, errors)
    await page.goto(base)
    await page.waitForSelector('.stage.static', { timeout: 15000 })
    assert(await page.locator('.stage-static-note').isVisible())
    assert(await page.locator('.hud').isHidden())
    assert(await page.locator('.poster-a').evaluate(image => image.complete && image.naturalWidth > 0 && Number(getComputedStyle(image).opacity) === 1))
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
    // The car falls back to the top view drawing.
    await page.locator('.sensor-map').evaluate(element => element.scrollIntoView({ block: 'center' }))
    await page.waitForTimeout(800)
    assert.equal(await page.locator('.sensor-map.ready').count(), 0)
    assert(await page.locator('.sensor-map .drawing img').isVisible(), 'the top view drawing is the fallback without WebGL')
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
  console.log('Reduced motion and the fallback without WebGL passed.')
} finally {
  await plain.close()
  server.close()
}
