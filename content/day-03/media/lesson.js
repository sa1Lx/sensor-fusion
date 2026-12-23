const panel = document.querySelector('#drift-demo')
const bias = panel.querySelector('#bias')
const duration = panel.querySelector('#duration')
const velocity = panel.querySelector('#velocity-plot')
const position = panel.querySelector('#position-plot')
const number = value => String(Number(value.toFixed(6)))

function plot(svg, seconds, end, power, unit) {
  const width = svg.clientWidth
  if (!width) return
  const left = 48, right = width-14, top = 30, bottom = 174
  // Four evenly spaced ticks with a nonzero scale for the flat trace.
  const target = Math.abs(end)/4 || 0.25
  const magnitude = 10 ** Math.floor(Math.log10(target))
  const tick = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find(n=>n*magnitude >= target) * magnitude
  const base = end < 0 ? -4*tick : 0
  const x = fraction => left + fraction*(right-left)
  const y = value => bottom - (value-base)/(4*tick)*(bottom-top)
  const lines = [`<text x="4" y="14">${unit}</text>`]
  for(let i=0;i<=4;i++) {
    const value = base + tick*i
    lines.push(`<path class="grid" d="M${left} ${y(value)}H${right}"/>
      <text x="${left-7}" y="${y(value)+4}" text-anchor="end">${number(value)}</text>`)
  }
  for(let i=0;i<=2;i++) {
    lines.push(`<text x="${x(i/2)}" y="196" text-anchor="middle">${seconds*i/2}</text>`)
  }
  lines.push(`<text x="${x(0.5)}" y="216" text-anchor="middle">Time (s)</text>`)
  // A quadratic Bezier with a horizontal starting tangent traces (t/T)^2 exactly.
  const curve = power === 1 ? 'L' : `Q${x(0.5)} ${y(0)} `
  lines.push(`<path class="trace" d="M${left} ${y(0)}${curve}${right} ${y(end)}"/>
    <circle cx="${right}" cy="${y(end)}" r="4"/>`)
  // On paper the drawing is narrower than on screen. The view box lets it shrink.
  svg.setAttribute('viewBox',`0 0 ${width} 222`)
  svg.innerHTML = lines.join('')
  const name = power===1 ? 'Velocity error' : 'Displacement error'
  svg.setAttribute('aria-label',`${name} from 0 to ${number(end)} ${unit} in ${seconds} seconds, ${end===0?'flat':power===1?'linear':'quadratic'}`)
}

function render() {
  const b = bias.valueAsNumber, t = duration.valueAsNumber
  const v = b*t, d = b*t*t/2
  panel.querySelector('#bias-label').value = b.toFixed(3)+' m/s²'
  panel.querySelector('#duration-label').value = t+' s'
  panel.querySelector('#final-v').value = number(v)+' m/s'
  panel.querySelector('#final-x').value = number(d)+' m'
  plot(velocity,t,v,1,'m/s')
  plot(position,t,d,2,'m')
}

panel.addEventListener('input',render)
panel.querySelector('#zero-bias').onclick=()=>{
  bias.value=0
  render()
}
panel.querySelector('#drift-reset').onclick=()=>{
  bias.value=bias.defaultValue
  duration.value=duration.defaultValue
  render()
}
render()
new ResizeObserver(render).observe(panel)
