// The homepage. Six parts, so that they can run side by side:
//
//   node tests/browser/home.mjs stage      the opening, every set, search, sound, cursor
//   node tests/browser/home.mjs sensor     the sensor, its inside and its noise show the numbers of their models
//   node tests/browser/home.mjs phone      the sensor inside a phone takes over the six numbers and gives them back
//   node tests/browser/home.mjs estimate   the same for the drive, the drift, the cloud, the path and the map
//   node tests/browser/home.mjs links      links land on complete words, and nothing out of sight is in the way of a control
//   node tests/browser/home.mjs widths     nothing is wider than the window

import assert from 'node:assert/strict'
import sharp from 'sharp'
import { positionError, velocityError } from '../../src/sim/drift.ts'
import { estimateRun } from '../../src/sim/estimate.ts'
import { G } from '../../src/sim/orientation.ts'
import { biasShift, cloud, positionSpread } from '../../src/sim/randomwalk.ts'
import { errorModel, sampleRate } from '../../src/sim/signal.ts'
import { days, fits, part, picture, setValue, watch } from './shared.mjs'

const wanted = process.argv.slice(2)
const runs = name => !wanted.length || wanted.includes(name)

/** Brightest tenth of a screenshot, 0 to 255. A black stage stays near zero. */
async function brightness(png) {
  const { data } = await sharp(png).resize(160, 100, { fit: 'fill' }).greyscale().raw().toBuffer({ resolveWithObject: true })
  const sorted = [...data].sort((a, b) => b - a)
  return sorted[Math.floor(sorted.length / 10)]
}

/** Scrolls to one beat of an act and waits until its set is on stage. */
async function visit(page, set, beat = 0) {
  await page.locator(`.act[data-set="${set}"] [data-beat]`).nth(beat).evaluate(element => element.scrollIntoView({ block: 'center' }))
  await page.waitForFunction(set => document.documentElement.dataset.act === set && window.__stage?.get(set), set, { timeout: 60000 })
}
const plain = text => Number(text.replace('\u2212', '-').replace(/[^\d.-]/g, ''))
const number = async (page, selector) => plain(await page.textContent(selector))

if (runs('stage')) await part('Homepage, stage', async ({ browser, base }) => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.setDefaultTimeout(15000)
  const errors = watch(page)
  const requests = []
  page.on('request', request => requests.push(request.url()))
  await page.goto(base, { waitUntil: 'domcontentloaded' })
  // The words are on the page before any 3D code arrives. The page's own clock says which file came first.
  assert.match((await page.textContent('h1')).replace(/\s+/g, ' ').trim(), /^Sensor Fusion$/)
  await page.waitForSelector('html.live', { timeout: 60000 })
  const engine = await page.evaluate(() => {
    const loaded = performance.getEntriesByType('navigation')[0].loadEventStart
    return performance.getEntriesByType('resource').filter(({ name }) => /\/(stage|apron)\.[\w-]+\.js$/.test(name)).map(({ startTime }) => startTime - loaded)
  })
  assert(engine.length >= 2 && engine.every(wait => wait >= 0), `the 3D engine was fetched before the page had loaded (${engine})`)
  assert.equal(await page.locator('.still:not([hidden])').count(), 0, 'stills are not fetched while the live picture runs')
  assert(!requests.some(url => /stills/.test(url)), 'a still was fetched although the live picture runs')

  // The lamp switches of the opening.
  for (const lamp of ['blue', 'yellow']) {
    const button = page.locator(`[data-lamp="${lamp}"]`)
    assert.equal(await button.getAttribute('aria-pressed'), 'true')
    await button.click()
    assert.equal(await button.getAttribute('aria-pressed'), 'false')
    await button.click()
    assert.equal(await button.getAttribute('aria-pressed'), 'true')
  }

  // Every act has its own set, a description, and a picture that is not black.
  const acts = await page.locator('.act').evaluateAll(list => list.map(act => ({ set: act.dataset.set, label: act.dataset.label })))
  assert.deepEqual(acts.map(act => act.set), ['apron', 'sensor', 'silicon', 'signal', 'ramp', 'strip', 'cloud', 'paddock', 'map'])
  for (const { set, label } of acts) {
    assert.match(label, /conceptual|illustrative/i, `the picture of ${set} is not described as conceptual`)
    await visit(page, set)
    assert.equal(await page.getAttribute('#stage', 'aria-label'), label)
    let light = 0
    for (let tries = 0; tries < 20 && light < 18; tries++) {
      await page.waitForTimeout(400)
      light = await brightness(await page.locator('#stage').screenshot())
    }
    assert(light >= 18, `the set ${set} is black (${light})`)
    await picture(page, `home-${set}`)
  }
  assert.deepEqual(errors, [])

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
  // The cursor layer follows the mouse. The system pointer stays visible under it.
  await page.mouse.move(700, 400)
  await page.mouse.move(730, 430, { steps: 5 })
  await page.waitForSelector('.cursor.on', { state: 'attached' })
  assert.notEqual(await page.evaluate(() => getComputedStyle(document.documentElement).cursor), 'none')
  assert.notEqual(await page.evaluate(() => getComputedStyle(document.body).cursor), 'none')
  assert.deepEqual(errors, [])
})

if (runs('sensor')) await part('Homepage, sensor', async ({ browser, base }) => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.setDefaultTimeout(30000)
  const errors = watch(page)
  await page.goto(base)
  await page.waitForSelector('html.live', { timeout: 60000 })

  // Six numbers. A level sensor at rest feels the ground push up. Turned, it spreads that push across its axes.
  await visit(page, 'sensor')
  await page.waitForSelector('.act.sensor.near')
  const readings = () => page.evaluate(() => Object.fromEntries(['m-fx', 'm-fy', 'm-fz', 'm-wx', 'm-wy', 'm-wz', 'hud-yaw', 'hud-pitch', 'hud-roll'].map(id => [id, Number(document.getElementById(id).textContent.replace('\u2212', '-').replace('°', ''))])))
  /** The readings once the sensor has come to rest. */
  const settled = async () => {
    let before = '', now = await readings()
    while (JSON.stringify(now) !== before) { before = JSON.stringify(now); await page.waitForTimeout(500); now = await readings() }
    return now
  }
  const level = await settled()
  assert.deepEqual([level['m-fx'], level['m-fy'], level['m-fz']], [0, 0, Number(G.toFixed(2))])
  await page.focus('#imu')
  for (const key of ['ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowRight', 'Shift+ArrowRight', 'Shift+ArrowRight']) await page.keyboard.press(key)
  const turned = await settled()
  const [yaw, pitch, roll] = ['hud-yaw', 'hud-pitch', 'hud-roll'].map(id => turned[id] * Math.PI / 180)
  assert(yaw && pitch && roll, 'the arrow keys turn the sensor about its three axes')
  const expected = [-G * Math.sin(pitch), G * Math.cos(pitch) * Math.sin(roll), G * Math.cos(pitch) * Math.cos(roll)]
  for (const [i, id] of ['m-fx', 'm-fy', 'm-fz'].entries()) assert(Math.abs(turned[id] - expected[i]) <= 0.03, `${id} shows ${turned[id]}, the angles give ${expected[i].toFixed(2)}`)
  assert(['m-wx', 'm-wy', 'm-wz'].every(id => turned[id] === 0), 'a sensor at rest has no angular rate')
  await page.keyboard.press('Home')
  assert.equal((await settled())['m-fz'], level['m-fz'])
  // A hand turns it too, and while it turns the gyroscopes report a rate.
  const box = await page.locator('#imu').boundingBox()
  const middle = [box.x + box.width * 0.6, Math.max(box.y, 0) + 300]
  await page.mouse.move(...middle)
  await page.mouse.down()
  let rate = 0
  for (let i = 1; i <= 24; i++) {
    await page.mouse.move(middle[0] + i * 6, middle[1] + i * 2)
    await page.waitForTimeout(20)
    const now = await readings()
    rate = Math.max(rate, ...['m-wx', 'm-wy', 'm-wz'].map(id => Math.abs(now[id])))
  }
  await page.mouse.up()
  assert(rate > 0.05, 'turning the sensor by hand shows no angular rate')
  assert.notEqual((await settled())['hud-yaw'], 0)
  await page.click('#hud-reset')
  assert.equal((await settled())['hud-yaw'], 0)
  for (const id of ['#hud-axes', '#hud-gravity']) {
    await page.click(id)
    assert.equal(await page.getAttribute(id, 'aria-pressed'), 'false')
    await page.click(id)
    assert.equal(await page.getAttribute(id, 'aria-pressed'), 'true')
  }
  // Open, its parts carry their names.
  await visit(page, 'sensor', 1)
  await page.waitForFunction(() => [...document.querySelectorAll('.sensor .part')].every(part => Number(part.style.opacity) > 0.9))

  // A push leaves the mass behind for a moment. Held still, the springs bring it back.
  await visit(page, 'silicon')
  await page.locator('#silicon-push').focus()
  await page.keyboard.press('End')
  assert.equal(await page.inputValue('#silicon-push'), '100')
  await page.waitForFunction(() => Number(document.querySelector('#silicon-share').textContent) >= 5)
  await page.waitForFunction(() => Number(document.querySelector('#silicon-share').textContent) <= 1)
  assert(await number(page, '#silicon-share') <= 100)

  // Averaging takes the scatter away and leaves the offset.
  await visit(page, 'signal')
  await page.locator('.signal .desk').evaluate(element => element.scrollIntoView({ block: 'center' }))
  let before = Infinity
  for (const count of [1, 10, 300]) {
    const choice = page.locator(`[name=signal-average][value="${count}"]`)
    await choice.evaluate(element => element.click())
    assert(await choice.isChecked())
    await page.waitForFunction(() => document.querySelector('#signal-result').textContent.includes('scatter'), null, { timeout: 15000 }).catch(() => {})
    await page.waitForTimeout(3500)
    const scatter = await number(page, '#signal-scatter'), mean = await number(page, '#signal-mean')
    assert(scatter < before * 0.7, `averaging ${count} samples leaves a scatter of ${scatter}`)
    if (count === 1) assert(Math.abs(scatter / errorModel.accelNoise - 1) < 0.2)
    assert(Math.abs(mean - errorModel.accelBias) < 0.02, `the average of ${mean} is far from the offset`)
    before = scatter
  }
  assert.deepEqual(errors, [])
})

// The reader's own phone as the sensor, played by the virtual sensors of the browser.
if (runs('phone')) await part('Homepage, phone', async ({ browser, base }) => {
  /** A phone that has scrolled to the six numbers. `first` runs in the page before its own scripts. */
  const open = async first => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
    const page = await context.newPage(), tools = await context.newCDPSession(page), errors = watch(page)
    page.setDefaultTimeout(30000)
    if (first) await page.addInitScript(first)
    for (const type of ['accelerometer', 'linear-acceleration', 'gyroscope', 'relative-orientation']) await tools.send('Emulation.setSensorOverrideEnabled', { enabled: true, type })
    const send = (type, reading) => tools.send('Emulation.setSensorOverrideReadings', { type, reading })
    /** Lays the phone down with its right side lowered by `roll` degrees, turning at `rate` in rad/s. An iPhone reports the force with the opposite sign. */
    const lay = async (roll, { sign = 1, rate = [0, 0, 0] } = {}) => {
      const angle = roll * Math.PI / 180, [x, y, z] = rate
      await Promise.all([
        send('accelerometer', { xyz: { x: -sign * G * Math.sin(angle), y: 0, z: sign * G * Math.cos(angle) } }),
        send('linear-acceleration', { xyz: { x: 0, y: 0, z: 0 } }),
        send('gyroscope', { xyz: { x, y, z } }),
        send('relative-orientation', { quaternion: { w: Math.cos(angle / 2), x: 0, y: Math.sin(angle / 2), z: 0 } })
      ])
    }
    /** Waits until the page shows these texts. If it never does, the message tells what it shows instead. */
    const shows = async expected => {
      let now = {}
      for (let tries = 0; tries < 60; tries++) {
        now = await page.evaluate(ids => Object.fromEntries(ids.map(id => [id, document.getElementById(id).textContent])), Object.keys(expected))
        if (Object.keys(expected).every(id => now[id] === expected[id])) return
        await page.waitForTimeout(200)
      }
      assert.deepEqual(now, expected)
    }
    await page.goto(base)
    await page.waitForSelector('html.live', { timeout: 60000 })
    await visit(page, 'sensor')
    await page.waitForSelector('.act.sensor.near')
    return { page, errors, lay, shows, pressed: () => page.getAttribute('#hud-phone', 'aria-pressed') }
  }
  const rest = { 'm-fx': '0.00', 'm-fy': '0.00', 'm-fz': G.toFixed(2), 'm-wx': '0.00', 'm-wy': '0.00', 'm-wz': '0.00', 'hud-yaw': '0.0°', 'hud-pitch': '0.0°', 'hud-roll': '0.0°' }

  {
    const { page, errors, lay, shows, pressed } = await open()
    const note = await page.textContent('#imu-note')
    assert.equal(await page.textContent('#hud-phone'), 'Use this phone')
    // With one cap more, the desk still fits a phone, upright and on its side.
    for (const [width, height] of [[844, 390], [667, 375], [320, 640], [390, 844]]) {
      await page.setViewportSize({ width, height })
      await visit(page, 'sensor')
      await page.waitForSelector('.act.sensor.near')
      const desk = await page.evaluate(() => ({ page: document.documentElement.scrollWidth, caps: [...document.querySelectorAll('.hud button, .hud summary')].map(cap => ({ cut: cap.scrollWidth > cap.clientWidth + 1, right: cap.getBoundingClientRect().right, bottom: cap.getBoundingClientRect().bottom })) }))
      assert(desk.page <= width, `the page is ${desk.page} wide in a phone of ${width}`)
      assert(desk.caps.length === 5 && desk.caps.every(cap => !cap.cut && cap.right <= width && cap.bottom <= height), `the desk does not fit ${width} by ${height}`)
    }
    // Two kinds of phone: one follows the standard, the other reports the force the other way round. The numbers come out alike.
    for (const sign of [1, -1]) {
      await lay(0, { sign })
      await page.waitForTimeout(300)
      await page.tap('#hud-phone')
      // Flat on a table the table pushes up.
      await shows({ 'm-fx': '0.0', 'm-fy': '0.0', 'm-fz': '9.8', 'm-wx': '0.00', 'm-wy': '0.00', 'm-wz': '0.00', 'hud-yaw': '0.0°', 'hud-pitch': '0.0°', 'hud-roll': '0.0°', 'hud-f': '9.8 m/s²' })
      assert.equal(await pressed(), 'true')
      assert(await page.locator('#hud-f').isVisible(), 'the length of the force is not in sight')
      assert.match(await page.textContent('#imu-note'), /^These six numbers now come from the sensor in this phone\./)
      assert.equal(await page.textContent('#imu-say'), await page.textContent('#imu-note'), 'a screen reader is told where the numbers come from')
      // On its side it feels the push along y too. The rates are those of its gyroscopes.
      await lay(35, { sign, rate: [0.4, 0, 1.2] })
      await shows({ 'm-fx': '0.0', 'm-fy': (G * Math.sin(35 * Math.PI / 180)).toFixed(1), 'm-fz': (G * Math.cos(35 * Math.PI / 180)).toFixed(1), 'm-wx': '0.00', 'm-wy': '\u22120.40', 'm-wz': '1.20', 'hud-yaw': '0.0°', 'hud-pitch': '0.0°', 'hud-roll': '35.0°' })
      // The model in the picture follows the phone, and nothing else turns it.
      await page.focus('#imu')
      await page.keyboard.press('ArrowRight')
      await page.waitForTimeout(600)
      await shows({ 'hud-yaw': '0.0°', 'hud-roll': '35.0°' })
      if (sign > 0) await picture(page, 'home-phone')
      await page.tap('#hud-phone')
      assert.equal(await pressed(), 'false')
      await shows(rest)
      assert.equal(await page.textContent('#imu-note'), note)
    }
    assert.deepEqual(errors, [])
    await page.context().close()
  }

  // A reader who says no keeps the model.
  {
    const { page, errors, shows, pressed } = await open(() => { DeviceMotionEvent.requestPermission = async () => 'denied' })
    await page.tap('#hud-phone')
    await page.waitForFunction(() => document.querySelector('#imu-note').textContent === 'This phone keeps its sensor to itself. You can still drag the model.')
    assert.equal(await pressed(), 'false')
    await shows(rest)
    await page.focus('#imu')
    await page.keyboard.press('ArrowRight')
    await shows({ 'hud-yaw': '6.0°' })
    assert.deepEqual(errors, [])
    await page.context().close()
  }

  // A computer with a mouse is not asked.
  const page = await browser.newPage()
  await page.goto(base)
  assert(await page.locator('#hud-phone').isHidden())
})

if (runs('estimate')) await part('Homepage, estimate', async ({ browser, base }) => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.setDefaultTimeout(30000)
  const errors = watch(page)
  await page.goto(base)
  await page.waitForSelector('html.live', { timeout: 60000 })

  // The drive: every readout is the sample of the model at the time shown, and the scores are its errors.
  const run = estimateRun()
  const scores = (await page.locator('.scores dd').allTextContents()).map(text => Number.parseFloat(text))
  assert.deepEqual(scores, ['imu', 'wheel', 'v'].map(key => Number(run.rmse[key].toFixed(2))))
  assert(run.rmse.v < run.rmse.imu && run.rmse.v < run.rmse.wheel, 'the fused estimate should have the smallest error')
  const times = []
  for (const far of [0.3, 0.7]) {
    await visit(page, 'ramp')
    await page.locator('#estimate').evaluate((beat, far) => { const box = beat.getBoundingClientRect(); scrollTo(0, scrollY + box.top + box.height * far - innerHeight / 2) }, far)
    // Wait until the car has caught up with the page.
    let before = ''
    await page.waitForTimeout(600)
    for (let now = await page.textContent('[data-now="t"]'); now !== before; now = await page.textContent('[data-now="t"]')) { before = now; await page.waitForTimeout(700) }
    const shown = await page.locator('#ramp-now').evaluate(list => Object.fromEntries([...list.querySelectorAll('[data-now]')].map(cell => [cell.dataset.now, Number.parseFloat(cell.textContent.replace('\u2212', '-'))])))
    const sample = run.samples.find(sample => Math.abs(sample.t - shown.t) < 0.006)
    assert(sample, `no sample of the run at ${shown.t} s`)
    for (const key of ['imu', 'wheel', 'v']) assert(Math.abs(sample[key] - shown[key]) <= 0.0501, `${key} at ${shown.t} s shows ${shown[key]}, the model gives ${sample[key]}`)
    times.push(shown.t)
  }
  assert(times[1] > times[0], 'the car drives forward as the page goes down')

  // Drift: a parked car, a constant bias and the two integrals of it.
  await visit(page, 'strip')
  for (const [bias, seconds] of [[0.01, 300], [-0.02, 60]]) {
    await setValue(page, '#rig-bias', bias)
    await setValue(page, '#rig-time', seconds)
    assert.equal(await number(page, '#rig-t'), seconds)
    assert(Math.abs(await number(page, '#rig-v') - velocityError(bias, seconds)) <= 0.005)
    assert(Math.abs(await number(page, '#rig-x') - positionError(bias, seconds)) <= 0.05)
  }
  assert.match(await page.locator('.drift a.button').getAttribute('href'), /day-03\/#/)
  await page.click('#rig-reset')
  assert.equal(await number(page, '#rig-x'), 450)
  await page.click('#rig-play')
  assert.match(await page.getAttribute('#rig-play', 'aria-label'), /^Pause/)
  await page.click('#rig-play')
  assert.match(await page.getAttribute('#rig-play', 'aria-label'), /^Play/)

  // Diffusion: the measured width of the simulated cloud agrees with the equation, and a bias moves it.
  await visit(page, 'cloud')
  await setValue(page, '#cloud-time', cloud.seconds)
  const width = positionSpread(errorModel.accelNoise, 1 / sampleRate, cloud.seconds * sampleRate)
  assert(Math.abs(await number(page, '#cloud-sigma') - width) <= 0.05)
  assert(Math.abs(await number(page, '#cloud-measured') / width - 1) < 0.08, 'the simulated cloud does not follow the equation')
  assert.equal(await number(page, '#cloud-shift'), 0)
  await page.locator('#cloud-bias').check()
  assert(Math.abs(await number(page, '#cloud-shift') - biasShift(cloud.bias, cloud.seconds)) <= 0.05)
  await page.click('#cloud-reset')
  assert.equal(await page.locator('#cloud-bias').isChecked(), false)

  // The learning path: one monument and one row for each lesson, and the progress of this browser.
  await visit(page, 'paddock', 1)
  assert.equal(await page.locator('.lesson').count(), days.length)
  assert.equal((await page.textContent('#path-count')).trim(), `0 / ${days.length}`)
  assert.match(await page.locator('.lesson .state').first().textContent(), /^\d+ items to tick off$/)

  // The planned sensors: a name in the list chooses the sensor on the car.
  await visit(page, 'map')
  assert.deepEqual((await page.locator('.sensors a').allTextContents()).map(text => text.trim()), ['Wheel speed sensor', 'Load cell', 'IMU', 'Suspension potentiometers'])
  assert.equal(await page.locator('.car-labels button').count(), 4)
  assert.match(await page.innerText('.sensor-map figcaption'), /Positions are illustrative/)
  await page.waitForSelector('.sensor-map.ready')
  const imu = page.locator('.sensors a[data-sensor="imu"]')
  await page.locator('.sensors a').first().focus()
  while (!(await imu.evaluate(link => link === document.activeElement))) await page.keyboard.press('Tab')
  assert(await page.locator('.car-panel').isVisible())
  assert.match(await page.textContent('.car-panel p'), /inertial measurement unit/i)
  assert.match(await page.getAttribute('.car-panel a', 'href'), /day-01\/#/)
  assert.equal(await page.getAttribute('[data-spot="imu"]', 'aria-pressed'), 'true')
  await page.keyboard.press('Escape')
  assert(await page.locator('.car-panel').isHidden())
  assert.equal(await page.getAttribute('.car-xray', 'aria-pressed'), 'false')
  await page.click('.car-xray')
  assert.equal(await page.getAttribute('.car-xray', 'aria-pressed'), 'true')
  await page.click('.car-reset')
  assert.equal(await page.getAttribute('.car-xray', 'aria-pressed'), 'false')
  // The car can be turned with the keyboard, and its links lead to headings that exist.
  await page.locator('.sensor-map .handle').focus()
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('Home')
  const targets = await page.locator('.sensors a').evaluateAll(links => links.map(link => link.href))
  const lesson = await browser.newPage()
  for (const target of targets) {
    await lesson.goto(target)
    assert.equal(await lesson.locator(`[id="${decodeURIComponent(new URL(target).hash.slice(1))}"]`).count(), 1, `${target} leads nowhere`)
  }
  assert.deepEqual(errors, [])
})

// A link into the page lands with its heading in view, and every control can be hit.
if (runs('links')) await part('Homepage, links', async ({ browser, base }) => {
  for (const phone of [false, true]) {
    const context = await browser.newContext(phone ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : { viewport: { width: 1440, height: 900 } })
    const page = await context.newPage(), where = phone ? 'on a phone' : 'on a wide screen'
    page.setDefaultTimeout(30000)
    const errors = watch(page)
    await page.goto(base)
    await page.waitForSelector('html.live', { timeout: 60000 })
    for (const id of ['lights', 'measurements', 'silicon', 'signal', 'estimate', 'drift', 'diffusion', 'path', 'planned-sensors']) {
      const seen = await page.evaluate(async id => {
        document.documentElement.style.scrollBehavior = 'auto'
        location.hash = '#' + id
        await new Promise(done => setTimeout(done, 250))
        const beat = document.getElementById(id), box = beat.querySelector('.heading').getBoundingClientRect()
        // A desk along the foot of the window takes its part of it.
        const desk = beat.closest('.act').querySelector('.desk.long')?.getBoundingClientRect()
        return [document.querySelector('.bar').getBoundingClientRect().bottom, box.top, box.bottom, desk?.top ?? innerHeight].map(Math.round)
      }, id)
      const [from, top, bottom, to] = seen
      assert(top >= from && bottom <= to, `#${id} lands ${where} with its heading from ${top} to ${bottom}, and ${from} to ${to} is free`)
    }
    // In the last window of the drift act the desk of the next act is already there, out of sight. It must not catch the clicks.
    const covered = await page.evaluate(async () => {
      scrollTo({ top: scrollY + document.querySelector('.act.strip').getBoundingClientRect().bottom - innerHeight, behavior: 'instant' })
      await new Promise(done => setTimeout(done, 400))
      return ['rig-play', 'rig-reset', 'rig-time', 'rig-bias'].filter(id => {
        const control = document.getElementById(id), box = control.getBoundingClientRect()
        const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)
        return !(control.contains(hit) || control.closest('label')?.contains(hit))
      })
    })
    assert.deepEqual(covered, [], `controls of the drift desk are covered ${where}`)
    if (phone) {
      // The first tap on a name shows the sensor on the car. While the page ends on the whole car, a tap follows the link.
      const names = page.locator('.sensors a[data-sensor]')
      await visit(page, 'map')
      await page.waitForSelector('.sensor-map.ready')
      await names.nth(1).tap()
      assert(await page.locator('.car-panel').isVisible(), 'a tap on a name shows its sensor')
      await page.locator('#planned-sensors').evaluate(beat => scrollTo({ top: scrollY + beat.getBoundingClientRect().top + innerHeight * 0.45, behavior: 'instant' }))
      await page.waitForFunction(() => document.querySelector('.car-panel').hidden)
      await names.nth(1).tap()
      await page.waitForURL(/day-01\/#/)
    }
    assert.deepEqual(errors, [])
    await context.close()
  }
})

// Nothing is wider than the window, at any beat and any width.
if (runs('widths')) await part('Homepage, widths', async ({ browser, base }) => {
  for (const width of [1920, 1024, 768, 390, 320]) {
    const page = await browser.newPage({ viewport: { width, height: width < 760 ? 844 : 900 } })
    const errors = watch(page)
    await page.goto(base)
    await page.waitForSelector('html.live', { timeout: 60000 })
    const beats = page.locator('.act [data-beat]')
    for (let i = 0; i < await beats.count(); i++) {
      await beats.nth(i).evaluate(element => element.scrollIntoView({ block: 'center' }))
      await page.waitForTimeout(60)
      assert(await fits(page), `beat ${i} of the homepage overflows at ${width}`)
    }
    await picture(page, `home-end-${width}`)
    assert.deepEqual(errors, [])
    await page.close()
  }
})
