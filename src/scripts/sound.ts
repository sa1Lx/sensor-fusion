// Optional sound, synthesised with the Web Audio API. There are no audio files.
//
// Sound is off by default. site.ts loads this file only once the reader has
// switched sound on, and the audio context is created on a press or a key
// stroke after that, never before. Everything is quiet instrument feedback:
// a tick for buttons, a blip for sliders, a low whirr while a 3D view is
// turned, and a tone that rises with the position error of the drift exhibit.

const LEVEL = 0.16
const DRAG = '[data-cursor="drag"], canvas.stage-canvas'

let context: AudioContext | undefined
let master: GainNode | undefined
let listeners: AbortController | undefined
let observer: MutationObserver | undefined
let whirr: { gain: GainNode; filter: BiquadFilterNode; source: AudioBufferSourceNode } | undefined
let tone: { gain: GainNode; oscillator: OscillatorNode } | undefined
let whirrTimer = 0, toneTimer = 0, lastBlip = 0

/** The audio context, created on first use. Call this from a press or key handler only. */
function audio(): AudioContext | undefined {
  if (context) {
    if (context.state === 'suspended' && !document.hidden) void context.resume()
    return context
  }
  // Browsers only let audio start from a press or a key stroke. Without one, wait for the next.
  if (navigator.userActivation && !navigator.userActivation.isActive) return undefined
  try {
    const Context = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!Context) return undefined
    context = new Context()
    master = context.createGain()
    master.gain.setValueAtTime(0, context.currentTime)
    master.gain.linearRampToValueAtTime(LEVEL, context.currentTime + 0.08)
    master.connect(context.destination)
  } catch {
    context = master = undefined
  }
  return context
}

/** A short note with a soft start and a fade, so it never clicks. */
function pip(frequency: number, seconds: number, level: number, type: OscillatorType = 'sine', delay = 0) {
  const ctx = audio()
  if (!ctx || !master) return
  const at = ctx.currentTime + delay
  const oscillator = ctx.createOscillator()
  const gain = ctx.createGain()
  oscillator.type = type
  oscillator.frequency.setValueAtTime(frequency, at)
  gain.gain.setValueAtTime(0.0001, at)
  gain.gain.linearRampToValueAtTime(level, at + 0.005)
  gain.gain.exponentialRampToValueAtTime(0.0001, at + seconds)
  oscillator.connect(gain).connect(master)
  oscillator.start(at)
  oscillator.stop(at + seconds + 0.03)
}

const tick = () => pip(1480, 0.045, 0.42, 'triangle')

/** Low filtered noise for turning a 3D view. It runs silent and is faded up by pointer speed. */
function whirrNodes() {
  if (whirr) return whirr
  const ctx = audio()
  if (!ctx || !master) return undefined
  const buffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate)
  const data = buffer.getChannelData(0)
  let seed = 22222
  for (let i = 0; i < data.length; i++) {
    // A fixed pseudo-random sequence, so the texture is the same on every visit.
    seed = (seed * 16807) % 2147483647
    data[i] = seed / 1073741823.5 - 1
  }
  const source = ctx.createBufferSource()
  source.buffer = buffer
  source.loop = true
  const filter = ctx.createBiquadFilter()
  filter.type = 'lowpass'
  filter.frequency.value = 180
  filter.Q.value = 0.9
  const gain = ctx.createGain()
  gain.gain.value = 0
  source.connect(filter).connect(gain).connect(master)
  source.start()
  whirr = { gain, filter, source }
  return whirr
}
function setWhirr(speed: number) {
  const nodes = speed > 0 ? whirrNodes() : whirr
  if (!nodes || !context) return
  const now = context.currentTime
  nodes.gain.gain.setTargetAtTime(Math.min(0.5, speed * 0.42), now, 0.05)
  nodes.filter.frequency.setTargetAtTime(170 + Math.min(900, speed * 620), now, 0.06)
}

/** The drift exhibit: pitch follows the position error on screen while the run plays. */
function setTone(metres: number | undefined) {
  if (!context || !master || context.state !== 'running') return
  const now = context.currentTime
  if (metres === undefined) {
    tone?.gain.gain.setTargetAtTime(0, now, 0.06)
    return
  }
  if (!tone) {
    const oscillator = context.createOscillator()
    const gain = context.createGain()
    oscillator.type = 'sine'
    oscillator.frequency.value = 110
    gain.gain.value = 0
    oscillator.connect(gain).connect(master)
    oscillator.start()
    tone = { gain, oscillator }
  }
  tone.oscillator.frequency.setTargetAtTime(Math.min(1400, 110 * (1 + Math.abs(metres) / 60)), now, 0.03)
  tone.gain.gain.setTargetAtTime(0.3, now, 0.05)
}

function watchDrift() {
  const readout = document.querySelector('#rig-x')
  const play = document.querySelector('#rig-play')
  if (!readout || !play) return
  observer = new MutationObserver(() => {
    clearTimeout(toneTimer)
    if (!play.classList.contains('playing')) return setTone(undefined)
    const metres = parseFloat((readout.textContent || '').replace('\u2212', '-'))
    if (Number.isFinite(metres)) setTone(metres)
    // The readout stops changing when the run ends or is paused.
    toneTimer = window.setTimeout(() => setTone(undefined), 240)
  })
  observer.observe(readout, { childList: true, characterData: true, subtree: true })
}

/** Switch sound on. Safe to call before any press: nothing is created until one happens. */
export function start(): void {
  if (listeners) return
  listeners = new AbortController()
  const options = { signal: listeners.signal, passive: true, capture: true } as const

  document.addEventListener('click', event => {
    const target = event.target as Element | null
    if (!target?.closest || target.closest('input, select, textarea')) return
    const press = target.closest('button, summary, a.button, [role="button"]')
    if (press && !press.matches(':disabled')) tick()
  }, options)

  document.addEventListener('change', event => {
    const box = event.target as HTMLInputElement | null
    if (box?.matches?.('input[type=checkbox], input[type=radio]')) pip(box.checked ? 1860 : 1100, 0.055, 0.4, 'triangle')
    else if (box?.matches?.('select')) tick()
  }, options)

  document.addEventListener('input', event => {
    const slider = event.target as HTMLInputElement | null
    if (!slider?.matches?.('input[type=range]')) return
    const now = performance.now()
    if (now - lastBlip < 55) return
    lastBlip = now
    const low = Number(slider.min || 0), high = Number(slider.max || 100)
    const share = high > low ? (slider.valueAsNumber - low) / (high - low) : 0
    pip(320 * 2 ** (share * 1.6), 0.07, 0.34)
  }, options)

  // Turning a 3D view: loudness and brightness follow the speed of the pointer.
  let dragging = false, lastX = 0, lastY = 0, lastAt = 0
  document.addEventListener('pointerdown', event => {
    if (!(event.target as Element | null)?.closest?.(DRAG)) return
    dragging = true
    lastX = event.clientX
    lastY = event.clientY
    lastAt = performance.now()
    whirrNodes()
  }, options)
  document.addEventListener('pointermove', event => {
    if (!dragging) return
    const now = performance.now()
    const gap = Math.max(1, now - lastAt)
    const speed = Math.hypot(event.clientX - lastX, event.clientY - lastY) / gap
    lastX = event.clientX
    lastY = event.clientY
    lastAt = now
    setWhirr(speed)
    clearTimeout(whirrTimer)
    whirrTimer = window.setTimeout(() => setWhirr(0), 90)
  }, options)
  const release = () => { if (dragging) { dragging = false; clearTimeout(whirrTimer); setWhirr(0) } }
  document.addEventListener('pointerup', release, options)
  document.addEventListener('pointercancel', release, options)

  // A hidden tab is silent.
  document.addEventListener('visibilitychange', () => {
    if (!context) return
    if (document.hidden) { setWhirr(0); setTone(undefined); void context.suspend() }
    else void context.resume()
  }, { signal: listeners.signal })

  watchDrift()

  // Switched on by a press just now: confirm with two rising notes.
  if (navigator.userActivation?.isActive) {
    pip(880, 0.09, 0.36)
    pip(1320, 0.12, 0.36, 'sine', 0.085)
  }
}

/** Switch sound off: fade out, then release the audio device. */
export function stop(): void {
  listeners?.abort()
  listeners = undefined
  observer?.disconnect()
  observer = undefined
  clearTimeout(whirrTimer)
  clearTimeout(toneTimer)
  const ctx = context, out = master
  context = master = whirr = tone = undefined
  if (!ctx || !out) return
  try {
    out.gain.cancelScheduledValues(ctx.currentTime)
    out.gain.setTargetAtTime(0, ctx.currentTime, 0.02)
  } catch { /* the context may already be closed */ }
  window.setTimeout(() => { ctx.close().catch(() => {}) }, 180)
}
