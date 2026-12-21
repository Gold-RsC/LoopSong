import type { ComponentParam, FunctionModuleDefinition } from '../schema/project'

function num(
  id: string,
  label: string,
  defaultValue: number,
  extra: Partial<Pick<ComponentParam, 'unit' | 'step' | 'min' | 'max' | 'help'>> = {},
): ComponentParam {
  return { id, label, kind: 'number', defaultValue, ...extra }
}

function bool(id: string, label: string, defaultValue: boolean): ComponentParam {
  return { id, label, kind: 'boolean', defaultValue }
}

const SOFT_START_SOURCE = `function init(step, start) {
  this.stepSize = step
  this.start = start
  this.value = start
}

function update(target) {
  const delta = target - this.value
  if (delta > this.stepSize) {
    this.value += this.stepSize
  } else if (delta < -this.stepSize) {
    this.value -= this.stepSize
  } else {
    this.value = target
  }
  return this.value
}

function reset() {
  this.value = this.start
}

function get() {
  return { out: this.value }
}

module.exports = { init, update, reset, get }`

const KALMAN_SOURCE = `function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max)
}

function init(Q, R, outMin, outMax, initialValue) {
  this.Q = Q
  this.R = R
  this.outMin = outMin
  this.outMax = outMax
  this.initialValue = initialValue
  this.p = 1
  this.out = initialValue
}

function update(x) {
  this.p = this.p + this.Q
  const k = this.p / (this.p + this.R)
  this.out = this.out + k * (x - this.out)
  this.p = (1 - k) * this.p
  this.out = clamp(this.out, this.outMin, this.outMax)
  return this.out
}

function reset() {
  this.p = 1
  this.out = this.initialValue
  return this.out
}

function get() {
  return { out: this.out, p: this.p }
}

module.exports = { init, update, reset, get }`

const HARMONIC_SOURCE = `function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max)
}

const TWO_PI = 2 * 3.1415926
const NOTCH_Q = 30
const HARMONICS = [2, 3, 5]

function makeNotch(initial) {
  return { x1: initial, x2: initial, y1: initial, y2: initial, b0: 0, b1: 0, a1: 0, a2: 0 }
}

function syncCoefficients(self) {
  const sampleFreq = self.tickRate || 20000
  for (let i = 0; i < HARMONICS.length; i += 1) {
    const notch = self.notches[i]
    const w0 = (TWO_PI * HARMONICS[i] * self.gridFreq) / sampleFreq
    const alpha = Math.sin(w0) / (2 * NOTCH_Q)
    const invA0 = 1 / (1 + alpha)
    const b1 = -2 * Math.cos(w0) * invA0
    notch.b0 = invA0
    notch.b1 = b1
    notch.a1 = b1
    notch.a2 = (1 - alpha) * invA0
  }
}

function notchUpdate(notch, input) {
  const output =
    notch.b0 * input +
    notch.b1 * notch.x1 +
    notch.b0 * notch.x2 -
    notch.a1 * notch.y1 -
    notch.a2 * notch.y2
  notch.x2 = notch.x1
  notch.x1 = input
  notch.y2 = notch.y1
  notch.y1 = output
  return output
}

function init(gain2, gain3, gain5, gridFreq, outMin, outMax, initialValue) {
  this.gain2 = gain2
  this.gain3 = gain3
  this.gain5 = gain5
  this.gridFreq = gridFreq
  this.outMin = outMin
  this.outMax = outMax
  this.initialValue = initialValue
  this.notches = [makeNotch(initialValue), makeNotch(initialValue), makeNotch(initialValue)]
  this.out = initialValue
  syncCoefficients(this)
}

function update(x) {
  const gains = [this.gain2, this.gain3, this.gain5]
  let y = x
  for (let i = 0; i < HARMONICS.length; i += 1) {
    y -= gains[i] * (y - notchUpdate(this.notches[i], y))
  }
  this.out = clamp(y, this.outMin, this.outMax)
  return this.out
}

function reset() {
  this.notches = [
    makeNotch(this.initialValue),
    makeNotch(this.initialValue),
    makeNotch(this.initialValue),
  ]
  this.out = this.initialValue
  return this.out
}

function get() {
  return { out: this.out }
}

module.exports = { init, update, reset, get }`

const SPLL_SOURCE = `const TEMPLATE_PI = 3.1415926
const TEMPLATE_TWO_PI = TEMPLATE_PI * 2
const SIN_LUT_SIZE = 512
const SIN_LUT_SCALE = SIN_LUT_SIZE / TEMPLATE_TWO_PI
const SIN_LUT = Float32Array.from({ length: SIN_LUT_SIZE }, function (_, index) {
  return Math.sin((2 * Math.PI * index) / SIN_LUT_SIZE)
})

function sinLut(theta) {
  let wrapped = theta % TEMPLATE_TWO_PI
  if (wrapped < 0) {
    wrapped += TEMPLATE_TWO_PI
  }
  const pos = wrapped * SIN_LUT_SCALE
  const index = Math.floor(pos)
  const frac = pos - index
  const y0 = SIN_LUT[index & (SIN_LUT_SIZE - 1)]
  const y1 = SIN_LUT[(index + 1) & (SIN_LUT_SIZE - 1)]
  return y0 + (y1 - y0) * frac
}

function init(gridFreq, omegaN, zeta) {
  this.gridFreq = gridFreq
  this.omegaN = omegaN
  this.zeta = zeta
  const dt = 1 / (this.tickRate || 20000)
  const wn = gridFreq * TEMPLATE_TWO_PI
  const x = wn * dt
  const y = x * x
  const temp = 1 / (x + y + 4)
  this.b0 = x * temp
  this.a1 = 2 * (4 - y) * temp
  this.a2 = (x - y - 4) * temp
  this.qb0 = 0.5 * y * temp
  this.qb1 = this.qb0 * 2
  const kp = (2 * zeta * omegaN) / TEMPLATE_TWO_PI
  const ki = (omegaN * omegaN) / TEMPLATE_TWO_PI
  this.lpfB0 = kp + ki * dt
  this.lpfB1 = -kp
  this.reset()
}

function reset() {
  this.u1 = 0
  this.u2 = 0
  this.osgU1 = 0
  this.osgU2 = 0
  this.osgQ1 = 0
  this.osgQ2 = 0
  this.ylf = 0
  this.errPrev = 0
  this.theta = 0
  this.sine = 0
  this.cosine = 0
  this.fo = 0
  this.u_Q = 0
  this.u_D = 0
}

function update(u) {
  const dt = 1 / (this.tickRate || 20000)
  const osgU0 = this.b0 * (u - this.u2) + this.a1 * this.osgU1 + this.a2 * this.osgU2
  const osgQ0 =
    this.qb0 * u + this.qb1 * this.u1 + this.qb0 * this.u2 + this.a1 * this.osgQ1 + this.a2 * this.osgQ2
  const uQ = this.cosine * osgU0 + this.sine * osgQ0
  const uD = this.cosine * osgQ0 - this.sine * osgU0
  const mag = Math.sqrt(uQ * uQ + uD * uD)
  const err = mag > 1e-6 ? uQ / mag : 0
  const ylf = this.ylf + this.lpfB0 * err + this.lpfB1 * this.errPrev
  this.ylf = ylf
  this.errPrev = err
  const fo = this.gridFreq + ylf
  let theta = this.theta + fo * dt * TEMPLATE_TWO_PI
  if (theta >= TEMPLATE_TWO_PI) {
    theta -= TEMPLATE_TWO_PI
  }
  this.theta = theta
  this.sine = sinLut(theta)
  this.cosine = sinLut(theta + TEMPLATE_PI / 2)
  this.u2 = this.u1
  this.u1 = u
  this.osgU2 = this.osgU1
  this.osgU1 = osgU0
  this.osgQ2 = this.osgQ1
  this.osgQ1 = osgQ0
  this.fo = fo
  this.u_Q = uQ
  this.u_D = uD
  return { fo, theta, sine: this.sine, cosine: this.cosine, u_Q: uQ, u_D: uD }
}

function get() {
  return {
    fo: this.fo,
    theta: this.theta,
    sine: this.sine,
    cosine: this.cosine,
    u_Q: this.u_Q,
    u_D: this.u_D,
  }
}

module.exports = { init, reset, update, get }`

const POWER_METER_SOURCE = `function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max)
}

const TWO_PI = 2 * 3.1415926
const SETTLE_CYCLES = 2
const FREQ_CYCLES = 4
const MIN_AMP = 1e-6

function makeSogi() {
  return { u1: 0, u2: 0, osgU1: 0, osgU2: 0, osgQ1: 0, osgQ2: 0 }
}

function sogiUpdate(sg, sample, b0, qb0, qb1, a1, a2) {
  const u2 = sg.u2
  const alpha = b0 * (sample - u2) + a1 * sg.osgU1 + a2 * sg.osgU2
  const beta = qb0 * sample + qb1 * sg.u1 + qb0 * u2 + a1 * sg.osgQ1 + a2 * sg.osgQ2
  sg.u2 = sg.u1
  sg.u1 = sample
  sg.osgU2 = sg.osgU1
  sg.osgU1 = alpha
  sg.osgQ2 = sg.osgQ1
  sg.osgQ1 = beta
  return { alpha, beta }
}

function init(gridFreq, minFreq, maxFreq) {
  this.gridFreq = clamp(gridFreq, minFreq, maxFreq)
  this.minFreq = minFreq
  this.maxFreq = maxFreq
  this.reset()
}

function reset() {
  this.vSogi = makeSogi()
  this.iSogi = makeSogi()
  this.alphaPrev = 0
  this.pSum = 0
  this.qSum = 0
  this.vSqSum = 0
  this.iSqSum = 0
  this.freqAvg = this.gridFreq
  this.freqSum = 0
  this.sampleCount = 0
  this.freqCycles = 0
  this.cycleCount = 0
  this.freqValid = false
  this.p = 0
  this.q = 0
  this.s = 0
  this.pf = 0
  this.vrms = 0
  this.irms = 0
  this.freq = 0
  this.locked = 0
  this.dataReadyFlag = 0
}

function update(v, i) {
  const tickRate = this.tickRate || 20000
  const x = (this.gridFreq * TWO_PI) / tickRate
  const y = x * x
  const temp = 1 / (x + y + 4)
  const b0 = x * temp
  const a1 = 2 * (4 - y) * temp
  const a2 = (x - y - 4) * temp
  const qb0 = 0.5 * y * temp
  const qb1 = qb0 * 2
  const voltage = sogiUpdate(this.vSogi, v, b0, qb0, qb1, a1, a2)
  const current = sogiUpdate(this.iSogi, i, b0, qb0, qb1, a1, a2)
  const vAlpha = voltage.alpha
  const vBeta = voltage.beta
  const iAlpha = current.alpha
  const iBeta = current.beta
  const pInst = vAlpha * iAlpha + vBeta * iBeta
  const qInst = vBeta * iAlpha - vAlpha * iBeta
  const zc = this.alphaPrev < 0 && vAlpha > 0
  this.alphaPrev = vAlpha
  if (zc && this.sampleCount > 0) {
    const n = this.sampleCount
    if (this.cycleCount < SETTLE_CYCLES) {
      this.cycleCount += 1
    } else {
      this.freqSum += n
      this.freqCycles += 1
      if (this.freqCycles >= FREQ_CYCLES) {
        this.freqAvg = (tickRate * this.freqCycles) / this.freqSum
        this.freqSum = 0
        this.freqCycles = 0
        this.freqValid = true
      }
      const p = (0.5 * this.pSum) / n
      const q = (0.5 * this.qSum) / n
      const vRms = Math.sqrt(this.vSqSum / (2 * n))
      const iRms = Math.sqrt(this.iSqSum / (2 * n))
      const apparent = vRms * iRms
      const valid =
        this.freqValid &&
        this.freqAvg >= this.minFreq &&
        this.freqAvg <= this.maxFreq &&
        vRms > MIN_AMP &&
        iRms > MIN_AMP
      this.locked = valid ? 1 : 0
      if (valid) {
        this.p = p
        this.q = q
        this.s = apparent
        this.pf = apparent > MIN_AMP ? p / apparent : 0
        this.vrms = vRms
        this.irms = iRms
        this.freq = this.freqAvg
        this.dataReadyFlag = 1
      }
    }
    this.pSum = 0
    this.qSum = 0
    this.vSqSum = 0
    this.iSqSum = 0
    this.sampleCount = 0
  }
  this.pSum += pInst
  this.qSum += qInst
  this.vSqSum += vAlpha * vAlpha + vBeta * vBeta
  this.iSqSum += iAlpha * iAlpha + iBeta * iBeta
  this.sampleCount += 1
  return {
    active_power: this.p,
    reactive_power: this.q,
    apparent_power: this.s,
    power_factor: this.pf,
    rms_voltage: this.vrms,
    rms_current: this.irms,
    freq: this.freq,
    locked: this.locked,
  }
}

function dataReady() {
  if (this.dataReadyFlag) {
    this.dataReadyFlag = 0
    return 1
  }
  return 0
}

function get() {
  return {
    active_power: this.p,
    reactive_power: this.q,
    apparent_power: this.s,
    power_factor: this.pf,
    rms_voltage: this.vrms,
    rms_current: this.irms,
    freq: this.freq,
    locked: this.locked,
  }
}

module.exports = { init, reset, update, dataReady, get }`

const DC_METER_SOURCE = `function init(windowSize) {
  this.windowSize = windowSize
  this.reset()
}

function reset() {
  this.count = 0
  this.average = 0
  this.min = 0
  this.max = 0
  this.outAverage = 0
  this.outRipple = 0
  this.outMin = 0
  this.outMax = 0
  this.dataReadyFlag = 0
}

function update(sample) {
  if (this.count === 0) {
    this.min = sample
    this.max = sample
  } else {
    if (sample < this.min) this.min = sample
    if (sample > this.max) this.max = sample
  }
  this.count += 1
  this.average += (sample - this.average) / this.count
  if (this.windowSize === 0) {
    this.outAverage = this.average
    this.outMin = this.min
    this.outMax = this.max
    this.outRipple = this.max - this.min
    this.dataReadyFlag = 1
  } else if (this.count >= this.windowSize) {
    this.outAverage = this.average
    this.outMin = this.min
    this.outMax = this.max
    this.outRipple = this.max - this.min
    this.dataReadyFlag = 1
    this.average = 0
    this.min = 0
    this.max = 0
    this.count = 0
  }
  return {
    average: this.outAverage,
    ripple: this.outRipple,
    min_value: this.outMin,
    max_value: this.outMax,
  }
}

function dataReady() {
  if (this.dataReadyFlag) {
    this.dataReadyFlag = 0
    return 1
  }
  return 0
}

function get() {
  return {
    average: this.outAverage,
    ripple: this.outRipple,
    min_value: this.outMin,
    max_value: this.outMax,
  }
}

module.exports = { init, reset, update, dataReady, get }`

const MPPT_SOURCE = `function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max)
}

function init(step, minDuty, maxDuty, period) {
  this.step = step
  this.minDuty = minDuty
  this.maxDuty = maxDuty
  this.period = period
  this.reset()
}

function reset() {
  this.duty = this.minDuty
  this.direction = 1
  this.prevPower = 0
  this.count = 0
}

function update(v, i) {
  const power = v * i
  this.count += 1
  if (this.count >= this.period) {
    this.count = 0
    if (power < this.prevPower) {
      this.direction = -this.direction
    }
    this.duty = clamp(this.duty + this.direction * this.step, this.minDuty, this.maxDuty)
    this.prevPower = power
  }
  return this.duty
}

function get() {
  return { out: this.duty }
}

module.exports = { init, reset, update, get }`

const SPWM_SOURCE = `function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max)
}

const TEMPLATE_PI = 3.1415926
const TEMPLATE_TWO_PI = TEMPLATE_PI * 2
const SIN_LUT_SIZE = 512
const SIN_LUT_SCALE = SIN_LUT_SIZE / TEMPLATE_TWO_PI
const SIN_LUT = Float32Array.from({ length: SIN_LUT_SIZE }, function (_, index) {
  return Math.sin((2 * Math.PI * index) / SIN_LUT_SIZE)
})

function sinLut(theta) {
  let wrapped = theta % TEMPLATE_TWO_PI
  if (wrapped < 0) {
    wrapped += TEMPLATE_TWO_PI
  }
  const pos = wrapped * SIN_LUT_SCALE
  const index = Math.floor(pos)
  const frac = pos - index
  const y0 = SIN_LUT[index & (SIN_LUT_SIZE - 1)]
  const y1 = SIN_LUT[(index + 1) & (SIN_LUT_SIZE - 1)]
  return y0 + (y1 - y0) * frac
}

function init(pwmFreq, phaseSync) {
  this.pwmFreq = pwmFreq
  this.phaseSync = phaseSync
  this.theta = 0
  this.duty = 0
}

function reset() {
  this.theta = 0
  this.duty = 0
}

function update(amp, freq, phase) {
  const amplitude = clamp(amp, 0, 1)
  const delta = (TEMPLATE_TWO_PI * freq) / this.pwmFreq
  let theta
  if (this.phaseSync) {
    theta = phase % TEMPLATE_TWO_PI
    if (theta < 0) {
      theta += TEMPLATE_TWO_PI
    }
  } else {
    theta = this.theta
  }
  const duty = clamp(0.5 + 0.5 * amplitude * sinLut(theta), 0.02, 0.98)
  const outTheta = theta
  this.duty = duty
  let nextTheta = theta + delta
  if (nextTheta >= TEMPLATE_TWO_PI) {
    nextTheta -= TEMPLATE_TWO_PI
  }
  this.theta = nextTheta
  return { duty, theta: outTheta }
}

function get() {
  return { duty: this.duty, theta: this.theta }
}

module.exports = { init, reset, update, get }`

const P_SOURCE = `function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max)
}

function init(kp, outMin, outMax, initialOutput) {
  this.kp = kp
  this.outMin = outMin
  this.outMax = outMax
  this.output = initialOutput
}

function update(now, target) {
  this.output = clamp(this.kp * (target - now), this.outMin, this.outMax)
  return this.output
}

function reset(initialOutput) {
  this.output = initialOutput
}

function get() {
  return { out: this.output }
}

module.exports = { init, update, reset, get }`

const PI_SOURCE = `function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max)
}

function init(kp, ki, outMin, outMax, initialOutput) {
  this.kp = kp
  this.ki = ki
  this.outMin = outMin
  this.outMax = outMax
  this.previousError = 0
  this.output = clamp(initialOutput, outMin, outMax)
}

function update(now, target) {
  const error = target - now
  const delta = this.kp * (error - this.previousError) + this.ki * error
  this.previousError = error
  this.output = clamp(this.output + delta, this.outMin, this.outMax)
  return this.output
}

function reset(initialOutput) {
  this.previousError = 0
  this.output = clamp(initialOutput, this.outMin, this.outMax)
}

function get() {
  return { out: this.output, previousError: this.previousError }
}

module.exports = { init, update, reset, get }`

const PD_SOURCE = `function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max)
}

function init(kp, kd, outMin, outMax, initialOutput) {
  this.kp = kp
  this.kd = kd
  this.outMin = outMin
  this.outMax = outMax
  this.previousError = 0
  this.previousPreviousError = 0
  this.count = 0
  this.output = clamp(initialOutput, outMin, outMax)
}

function update(now, target) {
  const error = target - now
  let delta = this.kp * (error - this.previousError)
  if (this.kd !== 0 && this.count >= 2) {
    delta += this.kd * (error - 2 * this.previousError + this.previousPreviousError)
  }
  this.output = clamp(this.output + delta, this.outMin, this.outMax)
  this.previousPreviousError = this.previousError
  this.previousError = error
  if (this.count < 2) {
    this.count += 1
  }
  return this.output
}

function reset(initialOutput) {
  this.previousError = 0
  this.previousPreviousError = 0
  this.count = 0
  this.output = clamp(initialOutput, this.outMin, this.outMax)
}

function get() {
  return { out: this.output, previousError: this.previousError }
}

module.exports = { init, update, reset, get }`

const PR_SOURCE = `function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max)
}

const TWO_PI = 2 * 3.1415926

function syncCoefficients() {
  const tickRate = this.tickRate || 20000
  const k = 2 * tickRate
  const w0 = TWO_PI * this.f0
  const kn = w0 / k
  const knSq = kn * kn
  const invDenom = 1 / (1 + knSq)
  this.b0 = ((2 * this.kr) / k) * invDenom
  this.b2 = -this.b0
  this.a1 = 2 * (knSq - 1) * invDenom
  this.a2 = 1
}

function init(kp, kr, f0, outMin, outMax) {
  this.kp = kp
  this.kr = kr
  this.f0 = f0
  this.outMin = outMin
  this.outMax = outMax
  syncCoefficients.call(this)
  this.e1 = 0
  this.e2 = 0
  this.r1 = 0
  this.r2 = 0
  this.output = 0
}

function update(now, target) {
  const error = target - now
  const resonance =
    this.b0 * error + this.b2 * this.e2 - this.a1 * this.r1 - this.a2 * this.r2
  this.e2 = this.e1
  this.e1 = error
  this.r2 = this.r1
  this.r1 = resonance
  this.output = clamp(this.kp * error + resonance, this.outMin, this.outMax)
  return this.output
}

function reset() {
  this.e1 = 0
  this.e2 = 0
  this.r1 = 0
  this.r2 = 0
  this.output = 0
}

function get() {
  return { out: this.output }
}

module.exports = { init, update, reset, get }`

function powerStageSource(kind: 'buck' | 'boost' | 'buckboost' | 'inverter'): string {
  const specific =
    kind === 'buck'
      ? `  const dEff = clamp(clamp(d, 0, 1) - this.loss, 0, 1)
  const vL = dEff * vin - this.vOut
  this.iL += (vL / this.L) * dt
  const iC = this.iL - this.iLoadSelect
  this.vOut += (iC / this.C) * dt
  const iLoad = loadCurrent(this.vOut, this.R, this.noLoad)
  const loss = deadTimeLoss(this.iL, this.fsw, this.dead_time)
  this.iLoadSelect = iLoad
  this.loss = loss
  return {
    v_out: this.vOut,
    i_L: this.iL,
    i_C: iC,
    i_load: iLoad,
    i_in: dEff * this.iL,
  }`
      : kind === 'boost'
        ? `  const dEff = clamp(clamp(d, 0, 1) - this.loss, 0, 1)
  const oneMinusD = 1 - dEff
  const vL = vin - oneMinusD * this.vOut
  this.iL += (vL / this.L) * dt
  const iC = oneMinusD * this.iL - this.iLoadSelect
  this.vOut += (iC / this.C) * dt
  const iLoad = loadCurrent(this.vOut, this.R, this.noLoad)
  const loss = deadTimeLoss(this.iL, this.fsw, this.dead_time)
  this.iLoadSelect = iLoad
  this.loss = loss
  return {
    v_out: this.vOut,
    i_L: this.iL,
    i_C: iC,
    i_load: iLoad,
    i_in: this.iL,
  }`
        : kind === 'buckboost'
          ? `  const dEff = clamp(clamp(d, 0, 1) - this.loss, 0, 1)
  const oneMinusD = 1 - dEff
  const vL = dEff * vin - oneMinusD * this.vOut
  this.iL += (vL / this.L) * dt
  const iC = oneMinusD * this.iL - this.iLoadSelect
  this.vOut += (iC / this.C) * dt
  const iLoad = loadCurrent(this.vOut, this.R, this.noLoad)
  const loss = deadTimeLoss(this.iL, this.fsw, this.dead_time)
  this.iLoadSelect = iLoad
  this.loss = loss
  return {
    v_out: this.vOut,
    i_L: this.iL,
    i_C: iC,
    i_load: iLoad,
    i_in: dEff * this.iL,
  }`
          : `  const dEff = clamp(clamp(d, 0, 1) - this.loss, 0, 1)
  const dDiff = 2 * dEff - 1
  const vBridge = dDiff * vin
  const vL = vBridge - this.vOut
  this.iL += (vL / this.L) * dt
  const iC = this.iL - this.iLoadSelect
  this.vOut += (iC / this.C) * dt
  const iLoad = loadCurrent(this.vOut, this.R, this.noLoad)
  const loss = deadTimeLoss(this.iL, this.fsw, this.dead_time)
  this.iLoadSelect = iLoad
  this.loss = loss
  return {
    v_out: this.vOut,
    i_L: this.iL,
    i_C: iC,
    i_load: iLoad,
    i_in: dDiff * this.iL,
    v_bridge: vBridge,
  }`
  return `function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max)
}

function loadCurrent(vOut, R, noLoad) {
  return noLoad ? 0 : vOut / R
}

function deadTimeLoss(iL, fsw, deadTime) {
  return deadTime * 0.000001 * fsw * Math.sign(iL)
}

function init(L, C, deadTime, fsw, R, noLoad, iL0, vout0) {
  this.L = L
  this.C = C
  this.dead_time = deadTime
  this.fsw = fsw
  this.R = R
  this.noLoad = noLoad
  this.iL0 = iL0
  this.vout0 = vout0
  this.reset()
}

function reset() {
  this.iL = this.iL0
  this.vOut = this.vout0
  this.loss = 0
  this.iLoadSelect = 0
}

function update(d, vin) {
  const dt = 1 / (this.tickRate || 20000)
${specific}
}

function get() {
  return {
    v_out: this.vOut,
    i_L: this.iL,
    i_load: this.iLoadSelect,
    loss: this.loss,
  }
}

module.exports = { init, reset, update, get }`
}

function powerParams(L: number, C: number, R: number): ComponentParam[] {
  return [
    num('L', '电感 L', L, { unit: 'H', step: 0.000001 }),
    num('C', '电容 C', C, { unit: 'F', step: 0.000001 }),
    num('dead_time', '死区 Td', 0.5, { unit: 'µs', step: 0.1 }),
    num('fsw', '开关频率 fsw', 20000, { unit: 'Hz', step: 1000 }),
    num('R', '负载电阻 R', R, { unit: 'Ω', step: 0.1 }),
    bool('no_load', '空载（忽略 R）', false),
    num('iL0', '电感电流初值', 0, { unit: 'A', step: 0.01 }),
    num('vout0', '输出电压初值', 0, { unit: 'V', step: 0.01 }),
  ]
}

function powerOutputs(includeBridge = false) {
  const outputs = [
    { id: 'v_out', label: '输出电压', unit: 'V', kind: 'number' as const },
    { id: 'i_L', label: '电感电流', unit: 'A', kind: 'number' as const },
    { id: 'i_C', label: '电容电流', unit: 'A', kind: 'number' as const },
    { id: 'i_load', label: '负载电流', unit: 'A', kind: 'number' as const },
    { id: 'i_in', label: '输入电流', unit: 'A', kind: 'number' as const },
  ]
  if (includeBridge) {
    outputs.push({ id: 'v_bridge', label: '桥臂电压', unit: 'V', kind: 'number' as const })
  }
  return outputs
}

const powerGetter = {
  name: 'get',
  label: '读取状态',
  fields: [
    { id: 'v_out', label: '输出电压', unit: 'V', kind: 'number' as const },
    { id: 'i_L', label: '电感电流', unit: 'A', kind: 'number' as const },
    { id: 'i_load', label: '负载电流', unit: 'A', kind: 'number' as const },
    { id: 'loss', label: '死区压降', unit: 'V', kind: 'number' as const },
  ],
}

const powerInputs = [
  { id: 'd', label: '占空比 d' },
  { id: 'vin', label: '输入电压 Vin', unit: 'V' },
]

export const builtinFunctionModulesExtra: FunctionModuleDefinition[] = [
  {
    id: 'builtin.module.soft-start',
    name: '软启动',
    description:
      '面向对象模块：init(step, start) 自动调用；update(target) 每次最多向目标移动 step；特殊 getter 读取内部输出。',
    libraryId: 'builtin-base',
    libraryName: '基础',
    source: SOFT_START_SOURCE,
    params: [
      num('step', '步长 step', 0.01, { step: 0.001, min: 0 }),
      num('start', '起始值', 0, { step: 0.001 }),
    ],
    methods: [
      {
        name: 'update',
        label: '更新',
        inputs: [{ id: 'target', label: '目标值' }],
        outputs: [{ id: 'out', label: 'out', kind: 'number' }],
      },
      {
        name: 'reset',
        label: '复位',
        inputs: [],
        outputs: [],
      },
    ],
    getter: {
      name: 'get',
      label: '读取状态',
      fields: [{ id: 'out', label: '软启动输出', kind: 'number' }],
    },
  },
  {
    id: 'builtin.module.kalman',
    name: 'Kalman 滤波',
    description:
      '面向对象模块：init(Q, R, out_min, out_max, initial_value) 自动调用；update(x) 执行一维 Kalman 滤波；特殊 getter 读取内部输出与协方差。',
    libraryId: 'builtin-filter',
    libraryName: '滤波',
    source: KALMAN_SOURCE,
    params: [
      num('Q', '系统噪声 Q', 1e-4, { step: 1e-5, min: 0 }),
      num('R', '测量噪声 R', 1e-2, { step: 1e-4, min: 0 }),
      num('out_min', '输出下限', -1e6, { step: 1 }),
      num('out_max', '输出上限', 1e6, { step: 1 }),
      num('initial_value', '初始值', 0, { step: 0.1 }),
    ],
    methods: [
      {
        name: 'update',
        label: '滤波更新',
        inputs: [{ id: 'x', label: '测量值' }],
        outputs: [{ id: 'out', label: 'out', kind: 'number' }],
      },
      {
        name: 'reset',
        label: '复位',
        inputs: [],
        outputs: [{ id: 'out', label: 'out', kind: 'number' }],
      },
    ],
    getter: {
      name: 'get',
      label: '读取状态',
      fields: [
        { id: 'out', label: '滤波输出', kind: 'number' },
        { id: 'p', label: '估计协方差 p', kind: 'number' },
      ],
    },
  },
  {
    id: 'builtin.module.harmonic',
    name: '谐波抑制滤波（2/3/5次）',
    description:
      '面向对象模块：init(gain_2, gain_3, gain_5, grid_freq, out_min, out_max, initial_value) 自动调用；update(x) 输出抑制后信号；特殊 getter 读取内部输出。',
    libraryId: 'builtin-filter',
    libraryName: '滤波',
    source: HARMONIC_SOURCE,
    params: [
      num('gain_2', '2 次抑制', 1, { step: 0.01, min: 0, max: 1 }),
      num('gain_3', '3 次抑制', 1, { step: 0.01, min: 0, max: 1 }),
      num('gain_5', '5 次抑制', 1, { step: 0.01, min: 0, max: 1 }),
      num('grid_freq', '基波频率', 50, { unit: 'Hz', step: 1, min: 0.1 }),
      num('out_min', '输出下限', -1e6, { step: 1 }),
      num('out_max', '输出上限', 1e6, { step: 1 }),
      num('initial_value', '初始值', 0, { step: 0.1 }),
    ],
    methods: [
      {
        name: 'update',
        label: '滤波更新',
        inputs: [{ id: 'x', label: 'x' }],
        outputs: [{ id: 'out', label: 'out', kind: 'number' }],
      },
      {
        name: 'reset',
        label: '复位',
        inputs: [],
        outputs: [{ id: 'out', label: 'out', kind: 'number' }],
      },
    ],
    getter: {
      name: 'get',
      label: '读取状态',
      fields: [{ id: 'out', label: '滤波输出', kind: 'number' }],
    },
  },
  {
    id: 'builtin.module.spll',
    name: 'SOGI 单相锁相环',
    description:
      '面向对象模块（对齐模板 measure/ac/spll）：init(grid_freq, omega_n, zeta) 自动调用（isr_freq 由工程 tickRate 提供）；update(ac_voltage) 按模板 out 字段顺序输出 fo / theta / sine / cosine / u_Q / u_D；特殊 getter 读取内部状态。',
    libraryId: 'builtin-measure',
    libraryName: '测量',
    source: SPLL_SOURCE,
    params: [
      num('grid_freq', '额定频率', 50, { unit: 'Hz', step: 1, min: 0.1 }),
      num('omega_n', '环路自然频率 ωn', 2 * 3.1415926 * 20, { unit: 'rad/s', step: 1, min: 0.1 }),
      num('zeta', '阻尼比 ζ', 0.707, { step: 0.01, min: 0.01 }),
    ],
    methods: [
      {
        name: 'update',
        label: '锁相更新',
        inputs: [{ id: 'ac_voltage', label: 'ac_voltage（电压采样）', unit: 'V' }],
        outputs: [
          { id: 'fo', label: 'fo', unit: 'Hz', kind: 'number' },
          { id: 'theta', label: 'theta', unit: 'rad', kind: 'number' },
          { id: 'sine', label: 'sine', kind: 'number' },
          { id: 'cosine', label: 'cosine', kind: 'number' },
          { id: 'u_Q', label: 'u_Q', unit: 'V', kind: 'number' },
          { id: 'u_D', label: 'u_D', unit: 'V', kind: 'number' },
        ],
      },
      { name: 'reset', label: '复位', inputs: [], outputs: [] },
    ],
    getter: {
      name: 'get',
      label: '读取状态',
      fields: [
        { id: 'fo', label: '输出频率 fo', unit: 'Hz', kind: 'number' },
        { id: 'theta', label: '相位 theta', unit: 'rad', kind: 'number' },
        { id: 'sine', label: '正弦 sine', kind: 'number' },
        { id: 'cosine', label: '余弦 cosine', kind: 'number' },
        { id: 'u_Q', label: 'u_Q', unit: 'V', kind: 'number' },
        { id: 'u_D', label: 'u_D', unit: 'V', kind: 'number' },
      ],
    },
  },
  {
    id: 'builtin.module.power-meter',
    name: '单相功率计',
    description:
      '面向对象模块（对齐模板 measure/ac/power_meter）：init(grid_freq, min_freq, max_freq) 自动调用（采样频率 sample_freq 由工程 tickRate 提供，grid_freq 对应模板 GRID_FREQUENCY）；update(voltage_sample, current_sample) 按模板 out 字段顺序输出 active_power / reactive_power / apparent_power / power_factor / rms_voltage / rms_current / freq / locked；dataReady() 按 Power_Meter_Data_Ready() 读取并清除 trigger.data_ready。',
    libraryId: 'builtin-measure',
    libraryName: '测量',
    source: POWER_METER_SOURCE,
    params: [
      num('grid_freq', '电网额定频率（GRID_FREQUENCY）', 50, {
        unit: 'Hz',
        step: 1,
        min: 0.1,
        help: '对应模板 GRID_FREQUENCY，SOGI 中心频率按 [min_freq, max_freq] 限幅；采样频率 sample_freq 由工程 tickRate 提供',
      }),
      num('min_freq', '最小频率', 45, { unit: 'Hz', step: 1, min: 0 }),
      num('max_freq', '最大频率', 55, { unit: 'Hz', step: 1, min: 0 }),
    ],
    methods: [
      {
        name: 'update',
        label: '测量更新',
        inputs: [
          { id: 'voltage_sample', label: 'voltage_sample（电压）', unit: 'V' },
          { id: 'current_sample', label: 'current_sample（电流）', unit: 'A' },
        ],
        outputs: [
          { id: 'active_power', label: 'active_power', unit: 'W', kind: 'number' },
          { id: 'reactive_power', label: 'reactive_power', unit: 'var', kind: 'number' },
          { id: 'apparent_power', label: 'apparent_power', unit: 'VA', kind: 'number' },
          { id: 'power_factor', label: 'power_factor', kind: 'number' },
          { id: 'rms_voltage', label: 'rms_voltage', unit: 'V', kind: 'number' },
          { id: 'rms_current', label: 'rms_current', unit: 'A', kind: 'number' },
          { id: 'freq', label: 'freq', unit: 'Hz', kind: 'number' },
          { id: 'locked', label: 'locked', kind: 'bool' },
        ],
      },
      { name: 'reset', label: '复位', inputs: [], outputs: [] },
      {
        name: 'dataReady',
        label: '数据就绪',
        description: '按 template 语义读取并清除就绪标志；读取到新数据时本 tick 输出触发。',
        inputs: [],
        outputs: [{ id: 'data_ready', label: 'data_ready', kind: 'trigger' }],
      },
    ],
    getter: {
      name: 'get',
      label: '读取状态',
      fields: [
        { id: 'active_power', label: '有功功率 active_power', unit: 'W', kind: 'number' },
        { id: 'reactive_power', label: '无功功率 reactive_power（感性为正）', unit: 'var', kind: 'number' },
        { id: 'apparent_power', label: '视在功率 apparent_power', unit: 'VA', kind: 'number' },
        { id: 'power_factor', label: '功率因数 power_factor', kind: 'number' },
        { id: 'rms_voltage', label: '电压有效值 rms_voltage', unit: 'V', kind: 'number' },
        { id: 'rms_current', label: '电流有效值 rms_current', unit: 'A', kind: 'number' },
        { id: 'freq', label: '频率 freq', unit: 'Hz', kind: 'number' },
        { id: 'locked', label: '锁定 locked', kind: 'bool' },
      ],
    },
  },
  {
    id: 'builtin.module.dc-meter',
    name: 'DC Meter 直流测量',
    description:
      '面向对象模块：init(window_size) 自动调用；update(sample) 输出窗口平均值、纹波与极值（无 data_ready 输出）；特殊 template 方法 dataReady() 读取并清除就绪标志，输出 trigger；特殊 getter 读取内部状态。',
    libraryId: 'builtin-measure',
    libraryName: '测量',
    source: DC_METER_SOURCE,
    params: [num('window_size', '窗口点数（0=无限）', 1000, { step: 1, min: 0 })],
    methods: [
      {
        name: 'update',
        label: '采样更新',
        inputs: [{ id: 'sample', label: '采样值' }],
        outputs: [
          { id: 'average', label: 'average', kind: 'number' },
          { id: 'ripple', label: 'ripple', kind: 'number' },
          { id: 'min_value', label: 'min_value', kind: 'number' },
          { id: 'max_value', label: 'max_value', kind: 'number' },
        ],
      },
      { name: 'reset', label: '复位', inputs: [], outputs: [] },
      {
        name: 'dataReady',
        label: '数据就绪',
        description: '按 template 语义读取并清除就绪标志；读取到新数据时本 tick 输出触发。',
        inputs: [],
        outputs: [{ id: 'data_ready', label: 'data_ready', kind: 'trigger' }],
      },
    ],
    getter: {
      name: 'get',
      label: '读取状态',
      fields: [
        { id: 'average', label: 'average', kind: 'number' },
        { id: 'ripple', label: 'ripple', kind: 'number' },
        { id: 'min_value', label: 'min_value', kind: 'number' },
        { id: 'max_value', label: 'max_value', kind: 'number' },
      ],
    },
  },
  {
    id: 'builtin.module.mppt',
    name: 'MPPT 扰动观察法',
    description:
      '面向对象模块（对齐模板 control/dc/mppt）：init(step, min_duty, max_duty, period) 自动调用；update(v_in, i_in) 输出 out（占空比）；特殊 getter 读取 out。',
    libraryId: 'builtin-control',
    libraryName: '控制器',
    source: MPPT_SOURCE,
    params: [
      num('step', '扰动步长', 0.01, { step: 0.001, min: 0 }),
      num('min_duty', '占空比下限', 0, { step: 0.01, min: 0 }),
      num('max_duty', '占空比上限', 1, { step: 0.01, min: 0 }),
      num('period', '扰动周期（tick）', 1000, { step: 1, min: 1 }),
    ],
    methods: [
      {
        name: 'update',
        label: '扰动更新',
        inputs: [
          { id: 'v_in', label: '输入电压 v_in', unit: 'V' },
          { id: 'i_in', label: '输入电流 i_in', unit: 'A' },
        ],
        outputs: [{ id: 'out', label: 'out', kind: 'number' }],
      },
      {
        name: 'reset',
        label: '复位',
        inputs: [],
        outputs: [],
      },
    ],
    getter: {
      name: 'get',
      label: '读取状态',
      fields: [{ id: 'out', label: '占空比', kind: 'number' }],
    },
  },
  {
    id: 'builtin.module.spwm',
    name: 'SPWM 调制器',
    description:
      '面向对象模块：init(pwm_freq, phase_sync) 自动调用；update(amp, freq, phase) 输出 duty 与本拍相位；特殊 getter 读取上次占空比与相位。',
    libraryId: 'builtin-control',
    libraryName: '控制器',
    source: SPWM_SOURCE,
    params: [
      num('pwm_freq', 'PWM 载波频率', 20000, { unit: 'Hz', step: 1000 }),
      bool('phase_sync', '外部相位同步', false),
    ],
    methods: [
      {
        name: 'update',
        label: '调制更新',
        inputs: [
          { id: 'amp', label: '调制比', unit: '0~1' },
          { id: 'freq', label: '输出频率', unit: 'Hz' },
          { id: 'phase', label: '外部相位', unit: 'rad', optional: true },
        ],
        outputs: [
          { id: 'duty', label: 'duty', kind: 'number' },
          { id: 'theta', label: 'theta', unit: 'rad', kind: 'number' },
        ],
      },
      { name: 'reset', label: '复位', inputs: [], outputs: [] },
    ],
    getter: {
      name: 'get',
      label: '读取状态',
      fields: [
        { id: 'duty', label: '上次占空比', kind: 'number' },
        { id: 'theta', label: '下一拍相位', unit: 'rad', kind: 'number' },
      ],
    },
  },
  {
    id: 'builtin.module.p',
    name: 'P 控制器',
    description:
      '面向对象模块：init(kp, out_min, out_max, initial_output) 自动调用；update(now, target) 输出比例控制量，reset(initial_output) 复位。',
    libraryId: 'builtin-control',
    libraryName: '控制器',
    source: P_SOURCE,
    params: [
      num('kp', 'Kp', 1, { step: 0.01 }),
      num('out_min', '输出下限', -10, { step: 0.1 }),
      num('out_max', '输出上限', 10, { step: 0.1 }),
      num('initial_output', '初始输出', 0, { step: 0.1 }),
    ],
    methods: [
      {
        name: 'update',
        label: '更新',
        inputs: [
          { id: 'now', label: '反馈 now' },
          { id: 'target', label: '目标 target' },
        ],
        outputs: [{ id: 'out', label: 'out', kind: 'number' }],
      },
      {
        name: 'reset',
        label: '复位',
        inputs: [{ id: 'initial_output', label: '初始输出' }],
        outputs: [],
      },
    ],
    getter: {
      name: 'get',
      label: '读取状态',
      fields: [{ id: 'out', label: '输出', kind: 'number' }],
    },
  },
  {
    id: 'builtin.module.pi',
    name: 'PI 控制器',
    description:
      '面向对象模块：init(kp, ki, out_min, out_max, initial_output) 自动调用（增益仅初始化固定）；update(now, target) 输出增量式 PI，reset(initial_output) 复位；特殊 getter 读取内部输出与上次误差。',
    libraryId: 'builtin-control',
    libraryName: '控制器',
    source: PI_SOURCE,
    params: [
      num('kp', 'Kp', 1, { step: 0.01 }),
      num('ki', 'Ki', 50, { step: 0.1 }),
      num('out_min', '输出下限', -10, { step: 0.1 }),
      num('out_max', '输出上限', 10, { step: 0.1 }),
      num('initial_output', '初始输出', 0, { step: 0.1 }),
    ],
    methods: [
      {
        name: 'update',
        label: '更新',
        inputs: [
          { id: 'now', label: '反馈 now' },
          { id: 'target', label: '目标 target' },
        ],
        outputs: [{ id: 'out', label: 'out', kind: 'number' }],
      },
      {
        name: 'reset',
        label: '复位',
        inputs: [{ id: 'initial_output', label: '初始输出' }],
        outputs: [],
      },
    ],
    getter: {
      name: 'get',
      label: '读取状态',
      fields: [
        { id: 'out', label: '输出', kind: 'number' },
        { id: 'previousError', label: '上次误差', kind: 'number' },
      ],
    },
  },
  {
    id: 'builtin.module.pd',
    name: 'PD 控制器',
    description:
      '面向对象模块：init(kp, kd, out_min, out_max, initial_output) 自动调用；update(now, target) 输出增量式 PD；特殊 getter 读取内部输出与上次误差。',
    libraryId: 'builtin-control',
    libraryName: '控制器',
    source: PD_SOURCE,
    params: [
      num('kp', 'Kp', 1, { step: 0.01 }),
      num('kd', 'Kd（二阶差分增益）', 0.001, { step: 0.001 }),
      num('out_min', '输出下限', -10, { step: 0.1 }),
      num('out_max', '输出上限', 10, { step: 0.1 }),
      num('initial_output', '初始输出', 0, { step: 0.1 }),
    ],
    methods: [
      {
        name: 'update',
        label: '更新',
        inputs: [
          { id: 'now', label: '反馈 now' },
          { id: 'target', label: '目标 target' },
        ],
        outputs: [{ id: 'out', label: 'out', kind: 'number' }],
      },
      {
        name: 'reset',
        label: '复位',
        inputs: [{ id: 'initial_output', label: '初始输出' }],
        outputs: [],
      },
    ],
    getter: {
      name: 'get',
      label: '读取状态',
      fields: [
        { id: 'out', label: '输出', kind: 'number' },
        { id: 'previousError', label: '上次误差', kind: 'number' },
      ],
    },
  },
  {
    id: 'builtin.module.pr',
    name: 'PR 控制器',
    description:
      '面向对象模块：init(kp, kr, f0, out_min, out_max) 自动调用；update(now, target) 输出理想比例谐振控制量；特殊 getter 读取内部输出。',
    libraryId: 'builtin-control',
    libraryName: '控制器',
    source: PR_SOURCE,
    params: [
      num('kp', 'Kp', 1, { step: 0.01 }),
      num('kr', 'Kr', 100, { step: 1 }),
      num('f0', '谐振频率 f0', 50, { unit: 'Hz', step: 1, min: 0 }),
      num('out_min', '输出下限', -10, { step: 0.1 }),
      num('out_max', '输出上限', 10, { step: 0.1 }),
    ],
    methods: [
      {
        name: 'update',
        label: '更新',
        inputs: [
          { id: 'now', label: '反馈 now' },
          { id: 'target', label: '目标 target' },
        ],
        outputs: [{ id: 'out', label: 'out', kind: 'number' }],
      },
      { name: 'reset', label: '复位', inputs: [], outputs: [] },
    ],
    getter: {
      name: 'get',
      label: '读取状态',
      fields: [{ id: 'out', label: '输出', kind: 'number' }],
    },
  },
  {
    id: 'builtin.module.half-bridge-buck',
    name: '半桥 Buck 开关电路',
    description:
      '面向对象模块：init(L, C, dead_time, fsw, R, no_load, iL0, vout0) 自动调用；update(d, vin) 推进平均开关模型。',
    libraryId: 'builtin-power',
    libraryName: '功率级',
    source: powerStageSource('buck'),
    params: powerParams(0.0001, 0.00047, 10),
    methods: [
      { name: 'update', label: '更新', inputs: powerInputs, outputs: powerOutputs() },
      { name: 'reset', label: '复位', inputs: [], outputs: [] },
    ],
    getter: powerGetter,
  },
  {
    id: 'builtin.module.half-bridge-boost',
    name: '半桥 Boost 开关电路',
    description:
      '面向对象模块：init(L, C, dead_time, fsw, R, no_load, iL0, vout0) 自动调用；update(d, vin) 推进平均开关模型。',
    libraryId: 'builtin-power',
    libraryName: '功率级',
    source: powerStageSource('boost'),
    params: powerParams(0.00022, 0.00047, 50),
    methods: [
      { name: 'update', label: '更新', inputs: powerInputs, outputs: powerOutputs() },
      { name: 'reset', label: '复位', inputs: [], outputs: [] },
    ],
    getter: powerGetter,
  },
  {
    id: 'builtin.module.four-switch-buck-boost',
    name: '四管 Buck-Boost 开关电路',
    description:
      '面向对象模块：init(L, C, dead_time, fsw, R, no_load, iL0, vout0) 自动调用；update(d, vin) 推进平均开关模型。',
    libraryId: 'builtin-power',
    libraryName: '功率级',
    source: powerStageSource('buckboost'),
    params: powerParams(0.00022, 0.00047, 50),
    methods: [
      { name: 'update', label: '更新', inputs: powerInputs, outputs: powerOutputs() },
      { name: 'reset', label: '复位', inputs: [], outputs: [] },
    ],
    getter: powerGetter,
  },
  {
    id: 'builtin.module.full-bridge-inverter',
    name: '全桥单相逆变开关电路',
    description:
      '面向对象模块：init(L, C, dead_time, fsw, R, no_load, iL0, vout0) 自动调用；update(d, vin) 推进全桥逆变平均模型。',
    libraryId: 'builtin-power',
    libraryName: '功率级',
    source: powerStageSource('inverter'),
    params: powerParams(0.002, 0.00001, 12),
    methods: [
      {
        name: 'update',
        label: '更新',
        inputs: [
          { id: 'd', label: '桥臂占空比 d（0.5 为零输出）' },
          { id: 'vin', label: '输入电压 Vin', unit: 'V' },
        ],
        outputs: powerOutputs(true),
      },
      { name: 'reset', label: '复位', inputs: [], outputs: [] },
    ],
    getter: powerGetter,
  },
]
