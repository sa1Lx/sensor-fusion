// Sample interval in seconds. Speeds in m/s, accelerations in m/s².
const dt = 0.02
const presets = [
  // Label, accelerometer σ, bias, wheel σ, spin %, lock %, Q, R
  ['Ideal sensors', 0, 0, 0, 0, 0, 0, 0],
  ['Noisy sensors', 1.5, 0, 1, 0, 0, 0.0009, 1],
  ['IMU drift', 0.2, 0.6, 0.12, 0, 0, 0.0001, 1],
  ['Hard acceleration with wheelspin', 0.25, 0, 0.2, 65, 0, 0.001, 0.04],
  ['Hard braking with wheel lockup', 0.25, 0, 0.2, 0, 100, 0.001, 0.04],
  ['Combined sensor errors', 0.65, 0.3, 0.45, 48, 90, 0.001, 0.2]
]

// A trapezoidal acceleration pulse from rest, a cruise, then a shorter brake pulse.
// Integrate each linear ramp analytically to give continuous speed and acceleration.
function ramp(t, duration) {
  const edge = duration / 10
  if (t <= 0) return 0
  if (t >= duration) return 1
  if (t > duration - edge) return 1 - ramp(duration - t, duration)
  const area = t < edge ? t*t/(2*edge) : t - edge/2
  return area / (duration - edge)
}
function velocity(t) {
  return 27 * (ramp(t,4) - ramp(t-9,3))
}

function update(v, p, acceleration, wheel, q, r) {
  const predicted = v + acceleration * dt
  const variance = p + q
  // Two perfectly certain inputs give an undefined ratio. Keep the prediction.
  const gain = variance + r === 0 ? 0 : variance / (variance + r)
  return {v: predicted + gain * (wheel-predicted), p: (1-gain)*variance, gain}
}

function simulate([accelNoise, bias, wheelNoise, spin, lock, q, r]) {
  let seed = 1701
  function uniform() {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
    return (seed+0.5) / 4294967296
  }
  const gaussian = () => Math.sqrt(-2*Math.log(uniform())) * Math.cos(2*Math.PI*uniform())
  const pulse = (t, start, end) => Math.max(0, Math.min(1, (t-start)/0.35, (end-t)/0.35))
  const samples = [{t:0, truth:0, imu:0, wheel:0, v:0, p:0, gain:0}]
  const keys = ['imu','wheel','v']
  const sums = {imu:0, wheel:0, v:0}
  for (let i=1; i<=600; i++) {
    const previous = samples[i-1]
    const t = i*dt
    const truth = velocity(t)
    const acceleration = (truth-previous.truth)/dt + bias + accelNoise*gaussian()
    const imu = previous.imu + acceleration*dt
    const slip = (spin*pulse(t,0.45,3.5) - lock*pulse(t,9.1,11.3))/100
    const wheel = truth*(1+slip) + wheelNoise*gaussian()
    const state = update(previous.v,previous.p,acceleration,wheel,q,r)
    const sample = {t,truth,imu,wheel,...state}
    samples.push(sample)
    for (const key of keys) sums[key] += (sample[key]-truth)**2
  }
  const rmse = Object.fromEntries(keys.map(k=>[k, Math.sqrt(sums[k]/(samples.length-1))]))
  return {samples, rmse}
}
export { dt, presets, velocity, update, simulate }
