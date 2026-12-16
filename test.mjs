import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { preview } from './serve.mjs'
import { once } from 'node:events'

const browser = await chromium.launch({channel:process.env.BROWSER_CHANNEL || 'chrome'})
const server = preview(0)
await once(server,'listening')
try {
  const base = 'http://127.0.0.1:'+server.address().port+'/sensor-fusion/'
  const page=await browser.newPage()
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
    assert.equal(await page.locator('.resource').count(),10)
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
  assert.equal(await page.locator('progress').getAttribute('value'),'1')
  assert.deepEqual(errors,[])
  console.log('Navigation, resources, equations, controls and layouts passed.')
} finally {
  server.close()
  await browser.close()
}
