import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { preview } from './serve.mjs'
import { once } from 'node:events'

import { dt, velocity, update, presets, simulate } from './content/day-01/media/model.js'

const closeTo=(a,b)=>assert(Math.abs(a-b)<1e-9,`${a} differs from ${b}`)
const step=update(10,0.3,2,12,0.1,0.6)
closeTo(step.gain,0.4)
closeTo(step.v,10.04+0.4*(12-10.04))
closeTo(step.p,0.24)
assert.deepEqual(update(5,0,0,8,0,0),{v:5,p:0,gain:0})
assert.equal(update(5,0,0,8,1,0).v,8)
assert.equal(update(5,0,0,8,0,1).v,5)
const runs=presets.map(([, ...values])=>simulate(values))
assert.deepEqual(runs[0].rmse,{imu:0,wheel:0,v:0})
assert.deepEqual(runs[5],simulate(presets[5].slice(1)))
assert.equal(velocity(0),0)
assert.equal(velocity(12),0)
assert.equal(velocity(6),27)
for (const {samples,rmse} of runs) {
  for(const [i,s] of samples.entries()) {
    assert(Object.values(s).every(Number.isFinite))
    assert(s.p>=0 && s.gain>=0 && s.gain<=1)
    if(i===0) continue
    const a=(s.truth-samples[i-1].truth)/dt
    assert(a>=-10.001 && a<=7.501)
    assert(s.t<=4 ? a>=0 : s.t<=9 ? a===0 : a<=0)
  }
  for (const key of ['imu','wheel','v']) {
    closeTo(rmse[key], Math.hypot(...samples.map(s=>s.truth-s[key]))/Math.sqrt(600))
  }
}
closeTo(simulate([0,0.5,0,0,0,0,1]).samples.at(-1).imu,6)
assert.equal(simulate([0,0,0,0,100,0,1]).samples[500].wheel,0)
assert(velocity(10)>0)
for (const i of [3,4]) assert(runs[i].rmse.v>runs[i].rmse.imu)
assert(runs[2].rmse.v>runs[2].rmse.wheel)
console.log('Prediction, covariance, synthetic motion, slip, drift and RMSE checks passed.')

const browser = await chromium.launch({channel:process.env.BROWSER_CHANNEL || 'chrome'})
const server = preview(0)
await once(server,'listening')
try {
  const base = 'http://127.0.0.1:'+server.address().port+'/sensor-fusion/'
  const page=await browser.newPage()
  // Verify player creation and chapter URLs without requiring streaming in tests.
  await page.route('https://www.youtube-nocookie.com/**',route=>route.fulfill({contentType:'text/html',body:'<html></html>'}))
  page.setDefaultTimeout(5000)
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('response',r=>{if(r.status()>=400) errors.push(r.url())})
  async function checkLayout(name,width) {
    await page.evaluate(()=>document.fonts.ready)
    assert(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth),name+' overflows at '+width)
    if(process.env.SCREENSHOTS) await page.screenshot({path:'test-results/'+name+width+'.png'})
  }
  for(const width of [1440,1024,768,390,320]) {
    await page.setViewportSize({width,height:900})
    await page.goto(base)
    await checkLayout('home',width)
    const targets=await page.locator('.drawing a').evaluateAll(links=>links.map(a=>a.getAttribute('href').split('#')[1]))
    assert.deepEqual(targets,['wheel-speed','load-cell','imu','suspension-travel'])
    assert.deepEqual(await page.locator('.sensors a').allTextContents(),['Wheel speed sensor','Load cell','IMU','Suspension potentiometers'])
    assert.equal(await page.textContent('.brand'),'Sensor Fusion')
    assert.equal(await page.getByText('Sailesh',{exact:false}).count(),0)
    await page.locator('.lesson').first().click()
    await page.waitForURL(base+'day-01/')
    await checkLayout('lesson',width)
    assert(await page.evaluate(ids=>ids.every(id=>document.getElementById(id)),targets))
    assert(await page.evaluate(()=>[...document.querySelectorAll('.katex-display')].every(el=>el.scrollWidth<=el.clientWidth+1)))
    assert.equal(await page.locator('.katex-display').count(),3)
    assert.equal(await page.locator('.resource').count(),9)
    assert.equal(await page.locator('.stage').count(),7)
    assert.equal(await page.locator('.answer:not([open])').count(),10)
    assert.equal(await page.locator('iframe').count(),0)
    assert.match(await page.innerText('.study-plan'),/44:38/)
    for(const [target,name] of [['#stage-3','featured'],['#velocity-lab','lab'],['.answer','answers']]){
      const el=page.locator(target).first()
      await el.evaluate(e=>e.scrollIntoView())
      if(name==='answers') await el.locator('summary').click()
      if(name==='featured') await el.locator('img').evaluate(img=>img.decode())
      await checkLayout(name,width)
    }
    assert.equal(await page.locator('.answer[open]').count(),1)
    assert.equal(await page.locator('polyline').count(),4)
    for(const toggle of await page.locator('.legend input').all()) {
      await toggle.uncheck()
      assert.equal(await page.locator('polyline').count(),3)
      await toggle.check()
    }
    for(let i=0;i<6;i++) await page.selectOption('#scenario',String(i))
    for(const field of await page.locator('.param input').all()) await field.press('Home')
    assert.equal(await page.textContent('#gain'),'0.0000')
    await page.click('#reset')
    assert.equal(await page.inputValue('#scenario'),'5')
    assert.equal(await page.innerText('#error-v'),runs[5].rmse.v.toFixed(2)+' m/s')
    await page.locator('#cursor').press('Home')
    assert.equal(await page.textContent('.time output'),'0.02 s')
    await page.locator('.player button').first().click()
    assert.match(await page.locator('iframe').getAttribute('src'),/youtube-nocookie\.com\/embed\/6qV3YjFppuc/)
    for (const [i,t] of [0,270,337,434].entries()) {
      await page.locator('.chapters a').nth(i).click()
      assert.equal(await page.locator('iframe').count(),1)
      assert.match(await page.locator('iframe').getAttribute('src'),new RegExp('IFeCIbljreY.*start='+t+'&'))
    }
    await page.click('.featured .close-player')
    assert.equal(await page.locator('iframe').count(),0)
    assert.equal(await page.textContent('article footer'),'Authored by Sailesh')
    assert(await page.evaluate(()=>[...document.querySelectorAll('.topics a[href*="day-01"],article a[href^="#"]')].every(a=>document.querySelector(a.hash))))
    if(width<961) await page.click('#menu')
    await page.locator('.topics a[href*="day-01/#resources"]').click()
    await page.waitForURL('**/#resources')
    await checkLayout('resources',width)
    await page.click('.pages a')
    await page.waitForURL(base)
    await page.locator(width>740?'.drawing text':'.sensors a').first().click()
    await page.waitForURL('**/day-01/#wheel-speed')
    await page.click('#search')
    await page.fill('input[type=search]','mathematical intuition')
    await page.keyboard.press('Enter')
    await page.waitForURL('**/#mathematical-intuition')
    await page.locator('#sigma').focus()
    await page.locator('#sigma').evaluate(el=>el.scrollIntoView({block:'center'}))
    await checkLayout('math',width)
    await page.keyboard.press('Home')
    assert.equal(await page.textContent('#estimate'),'23.20 m/s')
    await page.click('#theme')
    await page.click('#theme')
  }
  await page.locator('[data-question]').first().check()
  await page.click('#complete')
  await page.reload()
  assert(await page.locator('[data-question]').first().isChecked())
  assert.equal(await page.locator('#study-progress').getAttribute('value'),'1')
  assert.equal(await page.locator('.progress progress').getAttribute('value'),'1')
  assert.deepEqual(errors,[])
  console.log('Navigation, resources, equations, controls and layouts passed.')
} finally {
  server.close()
  await browser.close()
}
