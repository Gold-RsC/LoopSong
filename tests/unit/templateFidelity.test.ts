import { describe, it } from 'vitest'
import { builtinComponents } from '../../src/components/presets'
import { collectComponentDependencies } from '../../src/components/definitions'
import { compileProject } from '../../src/engine/compile'
import type { Simulation } from '../../src/engine/simulation'
import type { BlockInstance, Connection, Project } from '../../src/schema/project'

/**
 * 与 learning/template/measure/ac/*.c 逐行对应的参考实现。
 * 用于确认仿真组件的状态更新顺序与模板一致。
 */

const MATH_PI = 3.1415926
const TWO_PI = MATH_PI * 2
const INV_SQRT2 = 0.70710678

const SIN_LUT_SIZE = 512
const SIN_LUT_SCALE = SIN_LUT_SIZE / TWO_PI
const SIN_LUT = Float32Array.from({ length: SIN_LUT_SIZE }, (_, index) =>
  Math.sin((2 * Math.PI * index) / SIN_LUT_SIZE),
)

function wrapAngle(angle: number): number {
  return ((angle % TWO_PI) + TWO_PI) % TWO_PI
}

function sinLutWrapped(theta: number): number {
  const pos = theta * SIN_LUT_SCALE
  const index = Math.floor(pos)
  const frac = pos - index
  const y0 = SIN_LUT[index & (SIN_LUT_SIZE - 1)]
  const y1 = SIN_LUT[(index + 1) & (SIN_LUT_SIZE - 1)]
  return y0 + (y1 - y0) * frac
}

function sinLut(theta: number): number {
  return sinLutWrapped(wrapAngle(theta))
}

function clamp(value: number, minimum: number, maximum: number): number {
  return value < minimum ? minimum : value > maximum ? maximum : value
}

class RefSogi {
  b0 = 0
  b2 = 0
  a1 = 0
  a2 = 0
  qb0 = 0
  qb1 = 0
  qb2 = 0
  u = [0, 0, 0]
  osgU = [0, 0, 0]
  osgQu = [0, 0, 0]

  constructor(gridFreq: number, deltaT: number) {
    const x = gridFreq * TWO_PI * deltaT
    const y = x * x
    const temp = 1 / (x + y + 4)
    this.b0 = x * temp
    this.b2 = -this.b0
    this.a1 = 2 * (4 - y) * temp
    this.a2 = (x - y - 4) * temp
    this.qb0 = 0.5 * y * temp
    this.qb1 = this.qb0 * 2
    this.qb2 = this.qb0
  }

  update(acVoltage: number): void {
    this.u[0] = acVoltage
    this.osgU[0] =
      this.b0 * (this.u[0] - this.u[2]) + this.a1 * this.osgU[1] + this.a2 * this.osgU[2]
    this.osgQu[0] =
      this.qb0 * this.u[0] +
      this.qb1 * this.u[1] +
      this.qb2 * this.u[2] +
      this.a1 * this.osgQu[1] +
      this.a2 * this.osgQu[2]
    this.osgU[2] = this.osgU[1]
    this.osgU[1] = this.osgU[0]
    this.osgQu[2] = this.osgQu[1]
    this.osgQu[1] = this.osgQu[0]
    this.u[2] = this.u[1]
    this.u[1] = this.u[0]
  }
}

class RefSpll {
  b0 = 0
  b2 = 0
  a1 = 0
  a2 = 0
  qb0 = 0
  qb1 = 0
  qb2 = 0
  lpfB0 = 0
  lpfB1 = 0
  u = [0, 0, 0]
  osgU = [0, 0, 0]
  osgQu = [0, 0, 0]
  ylf = [0, 0]
  errPrev = 0
  theta = 0
  sine = 0
  cosine = 0
  fo = 0
  uQ = 0
  uD = 0

  constructor(
    private gridFreq: number,
    private isrFreq: number,
    omegaN: number,
    zeta: number,
  ) {
    const wn = gridFreq * TWO_PI
    const x = wn / isrFreq
    const y = x * x
    const temp = 1 / (x + y + 4)
    this.b0 = x * temp
    this.b2 = -this.b0
    this.a1 = 2 * (4 - y) * temp
    this.a2 = (x - y - 4) * temp
    this.qb0 = 0.5 * y * temp
    this.qb1 = this.qb0 * 2
    this.qb2 = this.qb0
    const kp = (2 * zeta * omegaN) / TWO_PI
    const ki = (omegaN * omegaN) / TWO_PI
    this.lpfB0 = kp + ki / isrFreq
    this.lpfB1 = -kp
  }

  update(acVoltage: number): void {
    this.u[0] = acVoltage
    this.osgU[0] =
      this.b0 * (this.u[0] - this.u[2]) + this.a1 * this.osgU[1] + this.a2 * this.osgU[2]
    this.osgQu[0] =
      this.qb0 * this.u[0] +
      this.qb1 * this.u[1] +
      this.qb2 * this.u[2] +
      this.a1 * this.osgQu[1] +
      this.a2 * this.osgQu[2]
    this.osgU[2] = this.osgU[1]
    this.osgU[1] = this.osgU[0]
    this.osgQu[2] = this.osgQu[1]
    this.osgQu[1] = this.osgQu[0]
    this.u[2] = this.u[1]
    this.u[1] = this.u[0]

    this.uQ = this.cosine * this.osgU[0] + this.sine * this.osgQu[0]
    this.uD = this.cosine * this.osgQu[0] - this.sine * this.osgU[0]
    const mag = Math.sqrt(this.uQ * this.uQ + this.uD * this.uD)
    const err = mag > 1e-6 ? this.uQ / mag : 0

    this.ylf[0] = this.ylf[1] + this.lpfB0 * err + this.lpfB1 * this.errPrev
    this.ylf[1] = this.ylf[0]
    this.errPrev = err
    this.fo = this.gridFreq + this.ylf[0]
    this.theta += this.fo * (1 / this.isrFreq) * TWO_PI
    if (this.theta >= TWO_PI) {
      this.theta -= TWO_PI
    }
    this.sine = sinLut(this.theta)
    this.cosine = sinLut(this.theta + MATH_PI / 2)
  }
}

class RefSliding {
  window: number[]
  sum: number
  idx = 0
  out: number

  constructor(
    private outMin: number,
    private outMax: number,
    initial: number,
  ) {
    this.window = Array.from({ length: 5 }, () => initial)
    this.sum = initial * 5
    this.out = initial
  }

  update(measurement: number): number {
    this.sum += measurement - this.window[this.idx]
    this.window[this.idx] = measurement
    this.idx = (this.idx + 1) % 5
    this.out = clamp(this.sum / 5, this.outMin, this.outMax)
    return this.out
  }
}

class RefKalman {
  p = 1
  out: number

  constructor(
    private q: number,
    private r: number,
    private outMin: number,
    private outMax: number,
    initial: number,
  ) {
    this.out = initial
  }

  update(measurement: number): number {
    this.p += this.q
    const k = this.p / (this.p + this.r)
    this.out += k * (measurement - this.out)
    this.p = (1 - k) * this.p
    this.out = clamp(this.out, this.outMin, this.outMax)
    return this.out
  }
}

class RefNotch {
  b0: number
  b1: number
  b2: number
  a1: number
  a2: number
  x1: number
  x2: number
  y1: number
  y2: number

  constructor(freq: number, sampleFreq: number, q: number, initial: number) {
    const w0 = (TWO_PI * freq) / sampleFreq
    const alpha = Math.sin(w0) / (2 * q)
    const invA0 = 1 / (1 + alpha)
    this.b1 = -2 * Math.cos(w0) * invA0
    this.b0 = invA0
    this.b2 = invA0
    this.a1 = this.b1
    this.a2 = (1 - alpha) * invA0
    this.x1 = initial
    this.x2 = initial
    this.y1 = initial
    this.y2 = initial
  }

  update(input: number): number {
    const output =
      this.b0 * input +
      this.b1 * this.x1 +
      this.b2 * this.x2 -
      this.a1 * this.y1 -
      this.a2 * this.y2
    this.x2 = this.x1
    this.x1 = input
    this.y2 = this.y1
    this.y1 = output
    return output
  }
}

class RefHarmonic {
  notches: RefNotch[]

  constructor(
    private gains: [number, number, number],
    sampleFreq: number,
    gridFreq: number,
    private outMin: number,
    private outMax: number,
    initial: number,
  ) {
    this.notches = [2, 3, 5].map(
      (harmonic) => new RefNotch(harmonic * gridFreq, sampleFreq, 30, initial),
    )
  }

  update(measurement: number): number {
    let y = measurement
    for (let index = 0; index < this.notches.length; index += 1) {
      y -= this.gains[index] * (y - this.notches[index].update(y))
    }
    return clamp(y, this.outMin, this.outMax)
  }
}

class RefSinAnalyzer {
  spll: RefSogi
  alphaPrev = 0
  ampSqSum = 0
  sqSum = 0
  dcSum = 0
  freqAvg: number
  freqSum = 0
  sampleCount = 0
  freqCycles = 0
  cycleCount = 0
  freqValid = false
  out = {
    rms: 0,
    freq: 0,
    amplitude: 0,
    theta: 0,
    rmsTotal: 0,
    dcOffset: 0,
    dataReady: 0,
    locked: 0,
  }

  constructor(
    private measureFreq: number,
    private minFreq: number,
    private maxFreq: number,
    private threshold: number,
    gridFrequency: number,
  ) {
    const grid = clamp(gridFrequency, minFreq, maxFreq)
    this.freqAvg = grid
    this.spll = new RefSogi(grid, 1 / measureFreq)
  }

  update(sample: number): void {
    this.out.dataReady = 0
    this.spll.update(sample)
    const alpha = this.spll.osgU[0]
    const beta = this.spll.osgQu[0]
    const magSq = alpha * alpha + beta * beta
    if (magSq > 1e-9) {
      let theta = Math.atan2(alpha, -beta)
      if (theta < 0) {
        theta += TWO_PI
      }
      this.out.theta = theta
    }
    const zc = this.alphaPrev < 0 && alpha > 0
    this.alphaPrev = alpha
    if (zc && this.sampleCount > 0) {
      const n = this.sampleCount
      const amp = Math.sqrt(this.ampSqSum / n)
      if (this.cycleCount < 2) {
        this.cycleCount += 1
      } else {
        this.freqSum += n
        this.freqCycles += 1
        if (this.freqCycles >= 4) {
          this.freqAvg = (this.measureFreq * this.freqCycles) / this.freqSum
          this.freqSum = 0
          this.freqCycles = 0
          this.freqValid = true
        }
        const valid =
          this.freqValid &&
          this.freqAvg >= this.minFreq &&
          this.freqAvg <= this.maxFreq &&
          amp * INV_SQRT2 >= this.threshold
        this.out.locked = valid ? 1 : 0
        if (valid) {
          this.out.rms = amp * INV_SQRT2
          this.out.amplitude = amp
          this.out.freq = this.freqAvg
          this.out.rmsTotal = Math.sqrt(this.sqSum / n)
          this.out.dcOffset = this.dcSum / n
          this.out.dataReady = 1
        }
      }
      this.ampSqSum = 0
      this.sqSum = 0
      this.dcSum = 0
      this.sampleCount = 0
    }
    this.ampSqSum += magSq
    this.sqSum += sample * sample
    this.dcSum += sample
    this.sampleCount += 1
  }
}

class RefPowerMeter {
  spllV: RefSogi
  spllI: RefSogi
  alphaPrev = 0
  pSum = 0
  qSum = 0
  vSqSum = 0
  iSqSum = 0
  freqAvg: number
  freqSum = 0
  sampleCount = 0
  freqCycles = 0
  cycleCount = 0
  freqValid = false
  out = {
    p: 0,
    q: 0,
    s: 0,
    pf: 0,
    vrms: 0,
    irms: 0,
    freq: 0,
    dataReady: 0,
    locked: 0,
  }

  constructor(
    private sampleFreq: number,
    private minFreq: number,
    private maxFreq: number,
    gridFrequency: number,
  ) {
    const grid = clamp(gridFrequency, minFreq, maxFreq)
    this.freqAvg = grid
    this.spllV = new RefSogi(grid, 1 / sampleFreq)
    this.spllI = new RefSogi(grid, 1 / sampleFreq)
  }

  update(voltageSample: number, currentSample: number): void {
    this.out.dataReady = 0
    this.spllV.update(voltageSample)
    this.spllI.update(currentSample)
    const vAlpha = this.spllV.osgU[0]
    const vBeta = this.spllV.osgQu[0]
    const iAlpha = this.spllI.osgU[0]
    const iBeta = this.spllI.osgQu[0]
    const pInst = vAlpha * iAlpha + vBeta * iBeta
    const qInst = vBeta * iAlpha - vAlpha * iBeta
    const zc = this.alphaPrev < 0 && vAlpha > 0
    this.alphaPrev = vAlpha
    if (zc && this.sampleCount > 0) {
      const n = this.sampleCount
      if (this.cycleCount < 2) {
        this.cycleCount += 1
      } else {
        this.freqSum += n
        this.freqCycles += 1
        if (this.freqCycles >= 4) {
          this.freqAvg = (this.sampleFreq * this.freqCycles) / this.freqSum
          this.freqSum = 0
          this.freqCycles = 0
          this.freqValid = true
        }
        const p = (0.5 * this.pSum) / n
        const q = (0.5 * this.qSum) / n
        const vRms = Math.sqrt(this.vSqSum / (2 * n))
        const iRms = Math.sqrt(this.iSqSum / (2 * n))
        const s = vRms * iRms
        const valid =
          this.freqValid &&
          this.freqAvg >= this.minFreq &&
          this.freqAvg <= this.maxFreq &&
          vRms > 1e-6 &&
          iRms > 1e-6
        this.out.locked = valid ? 1 : 0
        if (valid) {
          this.out.p = p
          this.out.q = q
          this.out.s = s
          this.out.pf = s > 1e-6 ? p / s : 0
          this.out.vrms = vRms
          this.out.irms = iRms
          this.out.freq = this.freqAvg
          this.out.dataReady = 1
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
  }
}

class RefSpwm {
  pwmFreq: number
  targetFreq: number
  theta = 0
  delta: number
  amplitude: number
  out = { duty: 0.5, theta: 0 }

  constructor(pwmFreq: number, targetFreq: number, amplitude: number) {
    this.pwmFreq = pwmFreq
    this.targetFreq = targetFreq
    this.delta = (2 * MATH_PI * targetFreq) / pwmFreq
    this.amplitude = clamp(amplitude, 0, 1)
  }

  setAmplitude(amplitude: number): void {
    this.amplitude = clamp(amplitude, 0, 1)
  }

  setFrequency(freq: number): void {
    this.targetFreq = freq
    this.delta = (2 * MATH_PI * freq) / this.pwmFreq
  }

  setPhase(theta: number): void {
    theta = theta % TWO_PI
    if (theta < 0) {
      theta += TWO_PI
    }
    this.theta = theta
  }

  update(): number {
    const duty = 0.5 + 0.5 * this.amplitude * sinLut(this.theta)
    this.out.duty = clamp(duty, 0.02, 0.98)
    this.out.theta = this.theta
    this.theta += this.delta
    if (this.theta >= TWO_PI) {
      this.theta -= TWO_PI
    }
    return this.out.duty
  }
}

function block(id: string, type: string, params: Record<string, unknown> = {}): BlockInstance {
  return {
    id,
    type,
    name: id,
    position: { x: 0, y: 0 },
    params,
  }
}

function connection(id: string, from: [string, string], to: [string, string]): Connection {
  return { id, from: { blockId: from[0], port: from[1] }, to: { blockId: to[0], port: to[1] } }
}

function createSimulation(
  componentId: string,
  sources: Array<Record<string, unknown>>,
  instanceParams: Record<string, unknown>,
): Simulation {
  const preset = builtinComponents.find((entry) => entry.id === componentId)
  if (!preset) {
    throw new Error(`缺少组件 ${componentId}`)
  }
  const blocks: BlockInstance[] = []
  const connections: Connection[] = []
  preset.inputs.forEach((input, index) => {
    blocks.push(
      block(`src${index}`, 'function', {
        waveform: 'sine',
        amplitude: 1,
        frequency: 50,
        phase: 0,
        offset: 0,
        ...sources[index],
      }),
    )
    connections.push(connection(`c${index}`, [`src${index}`, 'y'], ['inst', input.id]))
  })
  blocks.push(block('inst', 'component', { componentId, ...instanceParams }))
  const project: Project = {
    version: 1,
    meta: { name: 'template-fidelity', createdAt: '', updatedAt: '' },
    global: { tickRate: 20000, mode: 'max' },
    blocks,
    connections,
    components: collectComponentDependencies(preset, builtinComponents),
  }
  const { simulation, issues } = compileProject(project)
  if (!simulation) {
    throw new Error(issues.map((issue) => issue.message).join('; '))
  }
  return simulation
}

function output(simulation: Simulation, name: string): number {
  const target = simulation.blocks.find((entry) => entry.name === name)
  if (!target) {
    throw new Error(`缺少输出块 ${name}`)
  }
  return target.outputValues[0]
}

function expectClose(actual: number, expected: number, label: string): void {
  const difference = Math.abs(actual - expected)
  if (difference > 1e-9) {
    throw new Error(`${label} 不一致：实际 ${actual}，参考 ${expected}，差值 ${difference}`)
  }
}

describe('内置算法组件库与模板逐行一致性', () => {
  it('滑动平均与 sliding.c 的参考实现逐 tick 一致', () => {
    const simulation = createSimulation('builtin.diansai-sliding', [{}], {})
    const reference = new RefSliding(-1e6, 1e6, 0)
    for (let tick = 0; tick < 4000; tick += 1) {
      simulation.advance(1)
      const time = tick / 20000
      const sample = Math.sin(2 * Math.PI * 50 * time)
      reference.update(sample)
      expectClose(output(simulation, '输出 out'), reference.out, `tick ${tick} y`)
    }
  })

  it('Kalman 滤波与 kalman.c 的参考实现逐 tick 一致', () => {
    const simulation = createSimulation('builtin.diansai-kalman', [{}], {})
    const reference = new RefKalman(1e-4, 1e-2, -1e6, 1e6, 0)
    for (let tick = 0; tick < 4000; tick += 1) {
      simulation.advance(1)
      const time = tick / 20000
      const sample = Math.sin(2 * Math.PI * 50 * time)
      reference.update(sample)
      expectClose(output(simulation, '输出 out'), reference.out, `tick ${tick} y`)
    }
  })

  it('谐波滤波器与 harmonic.c 的参考实现逐 tick 一致', () => {
    const simulation = createSimulation('builtin.diansai-harmonic', [{ frequency: 100 }], {})
    const reference = new RefHarmonic([1, 1, 1], 20000, 50, -1e6, 1e6, 0)
    for (let tick = 0; tick < 4000; tick += 1) {
      simulation.advance(1)
      const time = tick / 20000
      const sample = Math.sin(2 * Math.PI * 100 * time)
      const expected = reference.update(sample)
      expectClose(output(simulation, '输出 out'), expected, `tick ${tick} y`)
    }
  })

  it('SOGI 锁相环与 spll_1ph_sogi.c 的参考实现逐 tick 一致', () => {
    const simulation = createSimulation('builtin.diansai-spll', [{}], {})
    const reference = new RefSpll(50, 20000, TWO_PI * 20, 0.707)
    const names = {
      fo: '输出 fo',
      theta: '输出 theta',
      sin: '输出 sine',
      cos: '输出 cosine',
      uQ: '输出 u_Q',
      uD: '输出 u_D',
    }
    for (let tick = 0; tick < 8000; tick += 1) {
      simulation.advance(1)
      const time = tick / 20000
      const sample = Math.sin(2 * Math.PI * 50 * time)
      reference.update(sample)
      expectClose(output(simulation, names.fo), reference.fo, `tick ${tick} fo`)
      expectClose(output(simulation, names.theta), reference.theta, `tick ${tick} theta`)
      expectClose(output(simulation, names.sin), reference.sine, `tick ${tick} sin`)
      expectClose(output(simulation, names.cos), reference.cosine, `tick ${tick} cos`)
      expectClose(output(simulation, names.uQ), reference.uQ, `tick ${tick} u_Q`)
      expectClose(output(simulation, names.uD), reference.uD, `tick ${tick} u_D`)
    }
  })

  it('正弦分析器与 sin_analyzer.c 的参考实现逐 tick 一致', () => {
    const simulation = createSimulation('builtin.diansai-sin-analyzer', [{}], {
      grid_freq: 100,
      min_freq: 45,
      max_freq: 55,
      zcd_threshold: 0.01,
    })
    const reference = new RefSinAnalyzer(20000, 45, 55, 0.01, 100)
    const names = {
      rms: '输出 rms',
      freq: '输出 freq',
      amplitude: '输出 amplitude',
      theta: '输出 theta',
      rmsTotal: '输出 rms_total',
      dcOffset: '输出 dc_offset',
      dataReady: '输出 data_ready',
      locked: '输出 locked',
    }
    for (let tick = 0; tick < 8000; tick += 1) {
      simulation.advance(1)
      const time = tick / 20000
      const sample = Math.sin(2 * Math.PI * 50 * time)
      reference.update(sample)
      expectClose(output(simulation, names.rms), reference.out.rms, `tick ${tick} rms`)
      expectClose(output(simulation, names.freq), reference.out.freq, `tick ${tick} freq`)
      expectClose(
        output(simulation, names.amplitude),
        reference.out.amplitude,
        `tick ${tick} amplitude`,
      )
      expectClose(output(simulation, names.theta), reference.out.theta, `tick ${tick} theta`)
      expectClose(
        output(simulation, names.rmsTotal),
        reference.out.rmsTotal,
        `tick ${tick} rms_total`,
      )
      expectClose(
        output(simulation, names.dcOffset),
        reference.out.dcOffset,
        `tick ${tick} dc_offset`,
      )
      expectClose(
        output(simulation, names.dataReady),
        reference.out.dataReady,
        `tick ${tick} data_ready`,
      )
      expectClose(output(simulation, names.locked), reference.out.locked, `tick ${tick} locked`)
    }
  })

  it('单相功率计与 power_meter.c 的参考实现逐 tick 一致', () => {
    const simulation = createSimulation(
      'builtin.diansai-power-meter',
      [{}, { phase: -Math.PI / 2 }],
      { grid_freq: 100, min_freq: 45, max_freq: 55 },
    )
    const reference = new RefPowerMeter(20000, 45, 55, 100)
    const names = {
      p: '输出 active_power',
      q: '输出 reactive_power',
      s: '输出 apparent_power',
      pf: '输出 power_factor',
      vrms: '输出 rms_voltage',
      irms: '输出 rms_current',
      freq: '输出 freq',
      dataReady: '输出 data_ready',
      locked: '输出 locked',
    }
    for (let tick = 0; tick < 8000; tick += 1) {
      simulation.advance(1)
      const time = tick / 20000
      const voltage = Math.sin(2 * Math.PI * 50 * time)
      const current = Math.sin(2 * Math.PI * 50 * time - Math.PI / 2)
      reference.update(voltage, current)
      expectClose(output(simulation, names.p), reference.out.p, `tick ${tick} P`)
      expectClose(output(simulation, names.q), reference.out.q, `tick ${tick} Q`)
      expectClose(output(simulation, names.s), reference.out.s, `tick ${tick} S`)
      expectClose(output(simulation, names.pf), reference.out.pf, `tick ${tick} PF`)
      expectClose(output(simulation, names.vrms), reference.out.vrms, `tick ${tick} Vrms`)
      expectClose(output(simulation, names.irms), reference.out.irms, `tick ${tick} Irms`)
      expectClose(output(simulation, names.freq), reference.out.freq, `tick ${tick} freq`)
      expectClose(
        output(simulation, names.dataReady),
        reference.out.dataReady,
        `tick ${tick} data_ready`,
      )
      expectClose(output(simulation, names.locked), reference.out.locked, `tick ${tick} locked`)
    }
  })

  it('SPWM 调制器与 spwm.c 的参考实现逐 tick 一致', () => {
    const simulation = createSimulation(
      'builtin.diansai-spwm',
      [
        { waveform: 'sine', amplitude: 0.8, frequency: 50, offset: 0.5 },
        { waveform: 'dc', amplitude: 50 },
        {},
      ],
      {},
    )
    const reference = new RefSpwm(20000, 50, 0.8)
    for (let tick = 0; tick < 4000; tick += 1) {
      simulation.advance(1)
      const time = tick / 20000
      reference.setAmplitude(0.5 + 0.8 * Math.sin(2 * Math.PI * 50 * time))
      reference.update()
      expectClose(output(simulation, '输出 duty'), reference.out.duty, `tick ${tick} duty`)
      expectClose(output(simulation, '输出 theta'), reference.out.theta, `tick ${tick} theta`)
    }
  })

  it('SPWM 外部相位同步对应 SPWM_Set_Phase', () => {
    const simulation = createSimulation(
      'builtin.diansai-spwm',
      [
        { waveform: 'dc', amplitude: 0.6 },
        { waveform: 'dc', amplitude: 50 },
        { waveform: 'ramp', amplitude: TWO_PI * 50, offset: -1 },
      ],
      { phase_sync: true },
    )
    const reference = new RefSpwm(20000, 50, 0.6)
    for (let tick = 0; tick < 2000; tick += 1) {
      simulation.advance(1)
      const time = tick / 20000
      reference.setPhase(-1 + TWO_PI * 50 * time)
      reference.update()
      expectClose(output(simulation, '输出 duty'), reference.out.duty, `tick ${tick} duty`)
      expectClose(output(simulation, '输出 theta'), reference.out.theta, `tick ${tick} theta`)
    }
  })
})
