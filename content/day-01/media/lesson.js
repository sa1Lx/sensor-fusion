import { presets, simulate } from './model.js'

const root = document.querySelector('article')
const tasks = [...root.querySelectorAll('.resource input')]
function countCompleted() {
  const count = tasks.filter(box=>box.checked).length
  root.querySelector('#study-count').textContent=`${count} of ${tasks.length} completed`
  root.querySelector('#study-progress').value=count
}
tasks.forEach(box=>box.addEventListener('change',countCompleted))
window.addEventListener('pageshow',countCompleted)
countCompleted()

// Only the selected video gets a network connection and a player.
let playing
function closeVideo() {
  if (!playing) return
  playing.querySelector('iframe').remove()
  playing.querySelector('button').hidden=false
  playing.closest('.resource').classList.remove('playing')
  playing=null
}
function play(player,start) {
  closeVideo()
  const iframe=document.createElement('iframe')
  iframe.title=player.closest('.resource').querySelector('h4').textContent
  iframe.src=`https://www.youtube-nocookie.com/embed/${player.dataset.video}?autoplay=1&start=${start}&playsinline=1`
  iframe.allow='autoplay; encrypted-media; picture-in-picture; fullscreen'
  iframe.referrerPolicy='strict-origin-when-cross-origin'
  player.querySelector('button').hidden=true
  player.closest('.resource').classList.add('playing')
  player.append(iframe)
  playing=player
  player.scrollIntoView({block:'center'})
}
for(const player of root.querySelectorAll('.player')) {
  const card=player.closest('.resource')
  player.querySelector('button').onclick=()=>play(player,0)
  const close=document.createElement('button')
  close.className='close-player'
  close.textContent='Close video'
  close.onclick=()=>{
    closeVideo()
    player.querySelector('button').focus()
  }
  player.after(close)
  for(const chapter of card.querySelectorAll('[data-start]')) {
    chapter.onclick=event=>{
      if(event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
      event.preventDefault()
      play(player,Number(chapter.dataset.start))
    }
  }
}

const lab = document.querySelector('#velocity-lab')
const fields = [
  ['Accelerometer noise σ','m/s²',0,3,0.05],
  ['Accelerometer bias','m/s²',-1,1,0.05],
  ['Wheel speed noise σ','m/s',0,2,0.01],
  ['Wheelspin','%',0,100,1],
  ['Wheel lockup','%',0,100,1],
  ['Process variance Q','(m/s)² per step',0,0.01,0.0001],
  ['Measurement variance R','(m/s)²',0,4,0.01]
]
const series = [
  ['truth','True velocity'],['wheel','Wheel speed'],['imu','IMU integral'],['v','Fused estimate']
]
const controls=fields.map(([label,unit,min,max,step],i)=>`
  <label class="param">${label} <output for="param${i}"></output>
    <input aria-label="${label}" id="param${i}" type="range" min="${min}" max="${max}" step="${step}" data-unit="${unit}">
  </label>`)

lab.innerHTML=`
  <div class="scenario">
    <label for="scenario">Scenario</label>
    <select id="scenario">${presets.map(([label],i)=>`<option value="${i}">${label}</option>`).join('')}<option disabled value="custom">Custom settings</option></select>
    <button type="button" id="reset">Reset</button>
  </div>
  <div class="legend">${series.map(([key,label])=>`<label class="${key}"><input type="checkbox" checked data-key="${key}">${label} <output></output></label>`).join('')}</div>
  <div class="plot"><svg role="img" aria-label="Velocity in metres per second over twelve seconds. Move the time slider to read each trace."></svg></div>
  <div class="time"><label for="cursor">Time</label><input type="range" id="cursor" min="1" max="600" step="1"><output for="cursor"></output></div>
  <div class="metrics">
    <div>Gain K<b id="gain"></b></div>
    <div>Estimated σ<b id="uncertainty"></b></div>
    ${series.slice(1).map(([key,label])=>`<div class="${key}">${label.split(' ')[0]} RMSE<b id="error-${key}"></b></div>`).join('')}
  </div>
  <p class="lab-note">Gain and estimated standard deviation refer to the selected instant. Root mean square error (RMSE) compares each trace with true velocity over all 12 seconds. Lower is better.</p>
  <fieldset><legend>Sensor errors</legend>${controls.slice(0,5).join('')}</fieldset>
  <fieldset><legend>Filter assumptions</legend>${controls.slice(5).join('')}</fieldset>
  <p class="lab-note" id="warning"></p>`
const find = selector=>lab.querySelector(selector)
const scenario=find('#scenario')
const inputs=[...lab.querySelectorAll('.param input')]
const toggles=[...lab.querySelectorAll('.legend input')]
const cursor=find('#cursor')
const svg=find('svg')
const speed=v=>`${v.toFixed(2)} m/s`
let data, x, y, plotWidth
let preset=5

function inspect() {
  const s=data.samples[Number(cursor.value)]
  find('.time output').textContent=s.t.toFixed(2)+' s'
  find('#gain').textContent=s.gain.toFixed(4)
  find('#uncertainty').textContent=Math.sqrt(s.p).toFixed(3)+' m/s'
  find('.marker').setAttribute('x1',x(s.t))
  find('.marker').setAttribute('x2',x(s.t))
  toggles.forEach(toggle=>{
    const key=toggle.dataset.key
    toggle.nextElementSibling.textContent=toggle.checked ? speed(s[key]) : 'Hidden'
    if(toggle.checked) {
      const point=find('circle.'+key)
      point.setAttribute('cx',x(s.t))
      point.setAttribute('cy',y(s[key]))
    }
  })
}
function chart() {
  const width=svg.clientWidth
  if (!width) return
  const height=svg.clientHeight
  const top=46, bottom=height-30, left=34
  plotWidth=width-left-15
  const values=data.samples.flatMap(s=>series.map(([key])=>s[key]))
  const low=Math.floor(Math.min(...values)/5)*5
  const high=Math.ceil(Math.max(...values)/5)*5
  x=t=>left+plotWidth*t/12
  y=v=>bottom-(v-low)*(bottom-top)/(high-low)
  const parts=['<text x="3" y="15">m/s</text>']
  for(const [start,end,label] of [[0,4,'Accelerate'],[4,9,'Cruise'],[9,12,'Brake']]) {
    parts.push(`<text x="${x((start+end)/2)}" y="30" text-anchor="middle">${label}</text>`)
    if(start) parts.push(`<path class="divider" d="M${x(start)} 37V${bottom}"/>`)
  }
  for(let n=low;n<=high;n+=high-low>40?10:5) {
    parts.push(`<path class="grid" d="M${left} ${y(n)}h${plotWidth}"/><text text-anchor="end" x="${left-7}" y="${y(n)+4}">${n}</text>`)
  }
  for(let t=0;t<=12;t+=2) parts.push(`<text text-anchor="middle" x="${x(t)}" y="${height-8}">${t}${t===12?' s':''}</text>`)
  // Draw the reference last so it stays visible when estimates coincide.
  for(const toggle of [toggles[1],toggles[2],toggles[3],toggles[0]]) {
    if (!toggle.checked) continue
    const key=toggle.dataset.key
    const points=data.samples.map(s=>x(s.t).toFixed(2)+','+y(s[key]).toFixed(2)).join(' ')
    parts.push(`<polyline class="${key}" points="${points}"/><circle class="${key}" r="3.5"/>`)
  }
  parts.push(`<line class="marker" y1="${top}" y2="${bottom}"/>`)
  svg.innerHTML=parts.join('')
  inspect()
}
function refresh() {
  const values=inputs.map(el=>{
    el.previousElementSibling.textContent=el.value+' '+el.dataset.unit
    return Number(el.value)
  })
  data=simulate(values)
  for (const [key,value] of Object.entries(data.rmse)) find('#error-'+key).textContent=speed(value)
  const [,,,,,q,r]=values
  find('#warning').textContent=q===0 && r===0 ?
    'Both variances are zero. The gain ratio is undefined, so this demo keeps the prediction and displays K = 0.' :
    q===0 ? 'With exact initial speed and Q = 0, the prediction stays perfectly certain in the model, even if the IMU drifts.' :
    r===0 ? 'With R = 0 and Q above zero, every wheel reading replaces the prediction, even at lockup.' :
    'Increase R to trust the wheel less. Increase Q to let wheel readings correct the prediction more strongly.'
  chart()
}
function reset() {
  scenario.value=String(preset)
  inputs.forEach((el,i)=>el.value=presets[preset][i+1])
  toggles.forEach(el=>el.checked=true)
  cursor.value=preset===3 ? 140 : 500
  refresh()
}
scenario.onchange=()=>{preset=Number(scenario.value);reset()}
find('#reset').onclick=reset
for (const el of inputs) el.oninput=()=>{scenario.value='custom';refresh()}
for (const el of toggles) el.onchange=chart
cursor.oninput=inspect
function selectTime(event) {
  const relative=(event.clientX-svg.getBoundingClientRect().left-34)/plotWidth
  cursor.value=Math.round(600*relative)
  inspect()
}
svg.onpointerdown=event=>{svg.setPointerCapture(event.pointerId);selectTime(event)}
svg.onpointermove=event=>{if(svg.hasPointerCapture(event.pointerId)) selectTime(event)}
reset()
new ResizeObserver(chart).observe(svg)
