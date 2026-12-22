// The drift exhibit: a stationary sensor, a constant acceleration bias and
// the position error that grows from it. Every number comes from src/sim/drift.ts.

import { niceLimit, positionError, velocityError } from '../../sim/drift.ts'

const NS = 'http://www.w3.org/2000/svg'
const DURATION = 300          // seconds of simulated time
const PLAYBACK = 6            // seconds of real time for a full run
const STROBE = 10             // seconds between ticks on the estimate lane

const el = (name: string, attributes: Record<string, string | number> = {}, text?: string) => {
  const node = document.createElementNS(NS, name)
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, String(value))
  if (text !== undefined) node.textContent = text
  return node
}
const trim = (value: number, digits: number) => value.toFixed(digits).replace(/^-(0(\.0+)?)$/, '$1')
const signed = (value: number) => (value < 0 ? '−' : '') + String(Math.abs(Number(value.toPrecision(6))))

export function initDrift() {
  const rig = document.getElementById('rig')
  if (!rig) return
  const svg = rig.querySelector<SVGSVGElement>('#rig-svg')!
  const time = rig.querySelector<HTMLInputElement>('#rig-time')!
  const bias = rig.querySelector<HTMLInputElement>('#rig-bias')!
  const compare = rig.querySelector<HTMLInputElement>('#rig-compare')!
  const play = rig.querySelector<HTMLButtonElement>('#rig-play')!
  const out = (id: string) => rig.querySelector<HTMLOutputElement>('#' + id)!
  const description = rig.querySelector('#rig-desc')!
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches

  let t = Number(time.value)
  let playing = 0
  let width = 0, height = 0

  // The sensor seen from above: an enclosure outline, a connector stub and its x and y axes.
  function sensor(className: string) {
    const group = el('g', { class: className })
    group.append(
      el('rect', { class: 'body', x: -15, y: -15, width: 30, height: 30, rx: 4 }),
      el('path', { class: 'body', d: 'M-15 -5h-5v10h5' }),
      el('path', { class: 'mark', d: 'M0 0h9M0 0v-9M-3 0h0.01' }),
      el('circle', { class: 'mark', r: 1.6 })
    )
    return group
  }

  function draw() {
    const b = bias.valueAsNumber
    const x = positionError(b, t), v = velocityError(b, t)
    const limit = niceLimit(Math.abs(positionError(b, DURATION)))
    const flip = b < 0
    const pad = width < 560 ? 30 : 56
    const lanes = compare.checked
    const laneA = lanes ? height * 0.3 : height * 0.42
    const laneB = height * 0.62
    const scaleY = height - 34
    // Distance to pixels. The true position sits at one end. A negative bias runs the scale the other way.
    const px = (metres: number) => flip ? width - pad - Math.abs(metres) / limit * (width - 2 * pad) : pad + Math.abs(metres) / limit * (width - 2 * pad)
    const origin = px(0), here = px(x)
    const anchor = flip ? 'end' : 'start'

    const nodes: SVGElement[] = []
    // Scale: five labelled divisions, each split in five.
    nodes.push(el('path', { class: 'scale-line', d: `M${pad} ${scaleY}H${width - pad}` }))
    for (let i = 0; i <= 25; i++) {
      const metres = limit * i / 25, major = i % 5 === 0
      nodes.push(el('path', { class: 'scale-tick' + (major ? ' major' : ''), d: `M${px(metres)} ${scaleY}v${major ? 9 : 5}` }))
      if (major && (width > 520 || i % 10 === 0)) {
        nodes.push(el('text', { x: px(metres), y: scaleY + 25, 'text-anchor': 'middle' }, `${flip && metres ? '−' : ''}${signed(metres)}${i === 25 ? ' m' : ''}`))
      }
    }
    // The datum: where the sensor really is, through both lanes.
    nodes.push(el('path', { class: 'datum', d: `M${origin} 16V${scaleY}` }))
    nodes.push(el('text', { class: 'lane-name', x: origin + (flip ? -24 : 24), y: 22, 'text-anchor': anchor }, 'True position, at rest'))

    // Estimate lane: a tick every 10 s shows the error accelerating.
    for (let s = STROBE; s <= Math.min(t, DURATION); s += STROBE) {
      const at = px(positionError(b, s))
      nodes.push(el('path', { class: 'strobe', d: `M${at} ${laneA - 7}v14` }))
      if (s % 60 === 0 && Math.abs(at - here) > 34 && Math.abs(at - origin) > 30) {
        nodes.push(el('text', { class: 'strobe-label', x: at, y: laneA - 14, 'text-anchor': 'middle' }, `${s} s`))
      }
    }
    const ghost = el('rect', { class: 'ghost', x: origin - 15, y: laneA - 15, width: 30, height: 30, rx: 4 })
    const estimate = sensor('est')
    estimate.setAttribute('transform', `translate(${here} ${laneA})`)
    nodes.push(ghost, estimate)
    // Dimension line from the truth to the estimate.
    const dimY = laneA + 34
    if (Math.abs(here - origin) > 4) {
      nodes.push(el('path', { class: 'dim', d: `M${origin} ${dimY - 5}v10M${here} ${dimY - 5}v10M${origin} ${dimY}H${here}` }))
    }
    const label = `${trim(x, 1).replace('-', '−')} m`
    const labelWidth = label.length * 8.2 + 14
    const room = Math.abs(here - origin) > labelWidth + 16
    const labelX = room ? (origin + here) / 2 : flip ? Math.min(here, origin) - labelWidth / 2 - 22 : Math.max(here, origin) + labelWidth / 2 + 22
    const clamped = Math.max(labelWidth / 2 + 2, Math.min(width - labelWidth / 2 - 2, labelX))
    nodes.push(el('rect', { class: 'dim-box', x: clamped - labelWidth / 2, y: dimY - 10, width: labelWidth, height: 20 }))
    nodes.push(el('text', { class: 'dim-text', x: clamped, y: dimY + 4.5, 'text-anchor': 'middle' }, label))

    if (lanes) {
      const reference = sensor('ref')
      reference.setAttribute('transform', `translate(${origin} ${laneB})`)
      nodes.push(reference)
      nodes.push(el('text', { class: 'lane-name', x: origin + (flip ? -24 : 24), y: laneB + 4, 'text-anchor': anchor }, 'Zero bias estimate, 0.0 m'))
    }
    svg.replaceChildren(...nodes)

    out('rig-t').value = `${Math.round(t)} s`
    out('rig-v').value = `${trim(v, 2).replace('-', '−')} m/s`
    out('rig-x').value = label
    out('rig-time-label').value = `${Math.round(t)} s`
    out('rig-bias-label').value = `${b.toFixed(3).replace('-', '−')} m/s²`
    time.value = String(t)
    time.setAttribute('aria-valuetext', `${Math.round(t)} seconds`)
    return { b, x, v }
  }

  function describe() {
    const b = bias.valueAsNumber
    description.textContent = `Top view of a distance scale. The true position stays at zero. With a bias of ${b.toFixed(3)} m/s² the estimated position is ${trim(positionError(b, t), 1)} m away after ${Math.round(t)} s, moving at ${trim(velocityError(b, t), 2)} m/s.`
  }

  function stop() {
    cancelAnimationFrame(playing)
    playing = 0
    play.classList.remove('playing')
    play.querySelector('span')!.textContent = t >= DURATION ? 'Replay' : 'Play'
    play.setAttribute('aria-label', t >= DURATION ? 'Replay the drift' : 'Play the drift')
    describe()
  }
  function start() {
    if (t >= DURATION) t = 0
    if (reducedMotion) { t = DURATION; draw(); return stop() }
    play.classList.add('playing')
    play.querySelector('span')!.textContent = 'Pause'
    play.setAttribute('aria-label', 'Pause the drift')
    let last = performance.now()
    const step = (now: number) => {
      t = Math.min(DURATION, t + (now - last) / 1000 * DURATION / PLAYBACK)
      last = now
      draw()
      if (t >= DURATION) return stop()
      playing = requestAnimationFrame(step)
    }
    playing = requestAnimationFrame(step)
  }

  play.addEventListener('click', () => playing ? stop() : start())
  rig.querySelector('#rig-reset')!.addEventListener('click', () => {
    stop()
    bias.value = bias.defaultValue
    compare.checked = true
    t = DURATION
    draw()
    stop()
  })
  time.addEventListener('input', () => { if (playing) stop(); t = time.valueAsNumber; draw(); describe() })
  bias.addEventListener('input', () => { draw(); describe() })
  compare.addEventListener('change', draw)

  const measure = () => {
    const box = svg.getBoundingClientRect()
    if (!box.width) return
    width = box.width; height = box.height
    svg.setAttribute('viewBox', `0 0 ${width} ${height}`)
    draw()
  }
  new ResizeObserver(measure).observe(svg)
  measure()
  stop()

  // Play once, the first time the exhibit is properly in view.
  if (!reducedMotion && 'IntersectionObserver' in window) {
    t = 0
    draw()
    stop()
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return
      observer.disconnect()
      if (!playing && t === 0) start()
    }, { threshold: 0.6 })
    observer.observe(rig.querySelector('.rig-track')!)
  }
}
