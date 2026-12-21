import { describe, expect, it } from 'vitest'
import { builtinComponents } from '../../src/components/presets'
import { collectComponentDependencies } from '../../src/components/definitions'
import { compileProject } from '../../src/engine/compile'
import { FunctionModuleHost } from '../../src/engine/functionRuntime'
import type { Simulation } from '../../src/engine/simulation'
import type { BlockInstance, Connection, Project } from '../../src/schema/project'

/** 与 learning/template/mbase.h 一致：MATH_PI = 3.1415926f。 */
const TEMPLATE_PI = 3.1415926
const TEMPLATE_TWO_PI = TEMPLATE_PI * 2
const TICK_RATE = 20000

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max)
}

function fastAtan2(y: number, x: number): number {
  const ax = Math.abs(x)
  const ay = Math.abs(y)
  const den = ax > ay ? ax : ay
  if (den === 0) {
    return 0
  }
  const a = (ax < ay ? ax : ay) / den
  const s = a * a
  let r = a * (0.999866 + s * (-0.3302995 + s * (0.180141 + s * (-0.085133 + s * 0.0208351))))
  if (ay > ax) {
    r = 0.5 * TEMPLATE_PI - r
  }
  if (x < 0) {
    r = TEMPLATE_PI - r
  }
  if (y < 0) {
    r = -r
  }
  return r
}

class RefSliding {
  private window: number[]
  private sum: number
  private index = 0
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

  update(x: number): number {
    this.sum += x - this.window[this.index]
    this.window[this.index] = x
    this.index = (this.index + 1) % 5
    this.out = clamp(this.sum / 5, this.outMin, this.outMax)
    return this.out
  }
}

class RefLpf {
  private alpha: number
  private y1: number
  out: number

  constructor(
    tickRate: number,
    cutoff: number,
    private outMin: number,
    private outMax: number,
    initial: number,
    twoPi = TEMPLATE_TWO_PI,
  ) {
    this.alpha = 1 - Math.exp((-twoPi * cutoff) / tickRate)
    this.y1 = initial
    this.out = initial
  }

  update(x: number): number {
    this.y1 += this.alpha * (x - this.y1)
    this.out = clamp(this.y1, this.outMin, this.outMax)
    return this.out
  }
}

class RefNotch {
  private b0: number
  private b1: number
  private a1: number
  private a2: number
  private x1: number
  private x2: number
  private y1: number
  private y2: number
  out: number

  constructor(tickRate: number, freq: number, q: number, initial: number) {
    const w0 = (TEMPLATE_TWO_PI * freq) / tickRate
    const alpha = Math.sin(w0) / (2 * q)
    const invA0 = 1 / (1 + alpha)
    this.b0 = invA0
    this.b1 = -2 * Math.cos(w0) * invA0
    this.a1 = this.b1
    this.a2 = (1 - alpha) * invA0
    this.x1 = initial
    this.x2 = initial
    this.y1 = initial
    this.y2 = initial
    this.out = initial
  }

  update(x: number): number {
    const y =
      this.b0 * x + this.b1 * this.x1 + this.b0 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2
    this.x2 = this.x1
    this.x1 = x
    this.y2 = this.y1
    this.y1 = y
    this.out = y
    return y
  }
}

class RefGoertzel {
  magnitude = 0
  phase = 0
  ready = false
  private sinW: number
  private cosW: number
  private coeff: number
  private magScale: number
  private s1 = 0
  private s2 = 0
  private count = 0

  constructor(
    sampleFreq: number,
    targetFreq: number,
    private windowSize: number,
    private atan: (y: number, x: number) => number = fastAtan2,
  ) {
    const w = (TEMPLATE_TWO_PI * targetFreq) / sampleFreq
    this.sinW = Math.sin(w)
    this.cosW = Math.cos(w)
    this.coeff = 2 * this.cosW
    this.magScale = windowSize > 0 ? 2 / windowSize : 0
  }

  update(sample: number): number {
    this.ready = false
    const s0 = sample + this.coeff * this.s1 - this.s2
    this.s2 = this.s1
    this.s1 = s0
    this.count += 1
    if (this.count >= this.windowSize) {
      const real = this.s1 * this.cosW - this.s2
      const imag = this.s1 * this.sinW
      this.magnitude = Math.sqrt(real * real + imag * imag) * this.magScale
      this.phase = this.atan(imag, real)
      this.ready = true
      this.s1 = 0
      this.s2 = 0
      this.count = 0
    }
    return this.magnitude
  }
}

class RefThd {
  fundamental = 0
  thd = 0
  dataReadyFlag = false
  private units: RefGoertzel[]

  constructor(
    sampleFreq: number,
    fundamentalFreq: number,
    private maxOrder: number,
  ) {
    const windowSize = Math.floor(sampleFreq / fundamentalFreq)
    this.units = [null as unknown as RefGoertzel]
    for (let h = 1; h <= 15; h += 1) {
      this.units.push(new RefGoertzel(sampleFreq, fundamentalFreq * h, windowSize))
    }
  }

  update(sample: number): void {
    for (let h = 1; h <= this.maxOrder; h += 1) {
      this.units[h].update(sample)
    }
    if (this.units[1].ready) {
      let sumSquare = 0
      for (let h = 2; h <= this.maxOrder; h += 1) {
        sumSquare += this.units[h].magnitude * this.units[h].magnitude
      }
      this.fundamental = this.units[1].magnitude
      this.thd = this.fundamental > 1e-9 ? Math.sqrt(sumSquare) / this.fundamental : 0
      this.dataReadyFlag = true
    }
  }

  dataReady(): number {
    if (this.dataReadyFlag) {
      this.dataReadyFlag = false
      return 1
    }
    return 0
  }
}

class RefProtect {
  over = 0
  under = 0
  tripped = 0
  private overCount = 0
  private underCount = 0
  private tripCount: number

  constructor(
    private overThreshold: number,
    private underThreshold: number,
    private hysteresis: number,
    tripCount: number,
  ) {
    this.tripCount = tripCount > 0 ? tripCount : 1
  }

  update(value: number): void {
    const over = this.over === 1
    const under = this.under === 1
    let overNext = over
    let underNext = under
    if (value > this.overThreshold) {
      overNext = true
    } else if (value < this.overThreshold - this.hysteresis) {
      overNext = false
    }
    if (value < this.underThreshold) {
      underNext = true
    } else if (value > this.underThreshold + this.hysteresis) {
      underNext = false
    }
    this.over = overNext ? 1 : 0
    this.under = underNext ? 1 : 0
    if (overNext) {
      if (this.overCount < this.tripCount) {
        this.overCount += 1
      }
    } else {
      this.overCount = 0
    }
    if (underNext) {
      if (this.underCount < this.tripCount) {
        this.underCount += 1
      }
    } else {
      this.underCount = 0
    }
    if (this.overCount >= this.tripCount || this.underCount >= this.tripCount) {
      this.tripped = 1
    }
  }
}

class RefCvCc {
  mode = 0
  out: number
  private vPrevError = 0
  private iPrevError = 0
  private vOutput: number
  private iOutput: number

  constructor(
    private kpV: number,
    private kiV: number,
    private kpI: number,
    private kiI: number,
    private switchMargin: number,
    private outMin: number,
    private outMax: number,
    initial: number,
  ) {
    this.vOutput = initial
    this.iOutput = initial
    this.out = initial
  }

  update(vOut: number, iOut: number, vTarget: number, iTarget: number): number {
    const errV = vTarget - vOut
    const deltaV = this.kpV * (errV - this.vPrevError) + this.kiV * errV
    this.vPrevError = errV
    this.vOutput = clamp(this.vOutput + deltaV, this.outMin, this.outMax)
    const errI = iTarget - iOut
    const deltaI = this.kpI * (errI - this.iPrevError) + this.kiI * errI
    this.iPrevError = errI
    this.iOutput = clamp(this.iOutput + deltaI, this.outMin, this.outMax)

    const dutyV = this.vOutput
    const dutyI = this.iOutput
    if (this.mode === 0) {
      if (iOut > iTarget) {
        this.mode = 1
      }
    } else if (iOut < iTarget - this.switchMargin) {
      this.mode = 0
    }
    let duty: number
    if (this.mode === 1) {
      duty = dutyI
      this.vOutput = clamp(dutyI, this.outMin, this.outMax)
    } else {
      duty = dutyV
      this.iOutput = clamp(dutyV, this.outMin, this.outMax)
    }
    this.out = clamp(duty, this.outMin, this.outMax)
    return this.out
  }
}

class RefDroop {
  freq: number
  amplitude: number
  private alpha: number
  private pY = 0
  private qY = 0
  private pMax: number
  private qMax: number

  constructor(
    tickRate: number,
    private freqNoload: number,
    private ampNoload: number,
    private m: number,
    private n: number,
    filterCutoff: number,
    twoPi = TEMPLATE_TWO_PI,
  ) {
    this.freq = freqNoload
    this.amplitude = ampNoload
    this.pMax = m > 0 ? freqNoload / m : 0
    this.qMax = n > 0 ? ampNoload / n : 0
    this.alpha = 1 - Math.exp((-twoPi * filterCutoff) / tickRate)
  }

  update(p: number, q: number): void {
    this.pY += this.alpha * (p - this.pY)
    this.qY += this.alpha * (q - this.qY)
    const pFilt = clamp(this.pY, -this.pMax, this.pMax)
    const qFilt = clamp(this.qY, -this.qMax, this.qMax)
    this.freq = this.freqNoload - this.m * pFilt
    this.amplitude = this.ampNoload - this.n * qFilt
  }
}

interface ModuleRunner {
  call: (method: string, ...args: number[]) => unknown
}

function createModule(moduleId: string, initArgs: Record<string, unknown>): ModuleRunner {
  const host = new FunctionModuleHost(
    [],
    [{ id: 'default', moduleId, initArgs: structuredClone(initArgs) }],
    TICK_RATE,
  )
  host.ensureInstance('key', moduleId, 'default')
  return {
    call: (method, ...args) => host.callMethod('key', moduleId, 'default', method, args),
  }
}

function createComponentSimulation(
  componentId: string,
  sources: Array<Record<string, unknown>>,
  params: Record<string, unknown>,
): Simulation {
  const preset = builtinComponents.find((entry) => entry.id === componentId)
  if (!preset) {
    throw new Error(`缺少组件 ${componentId}`)
  }
  const blocks: BlockInstance[] = []
  const connections: Connection[] = []
  preset.inputs.forEach((input, index) => {
    blocks.push({
      id: `src${index}`,
      type: 'function',
      name: `src${index}`,
      position: { x: 0, y: index * 100 },
      params: {
        waveform: 'sine',
        amplitude: 1,
        frequency: 50,
        phase: 0,
        offset: 0,
        ...sources[index],
      },
    })
    connections.push({
      id: `c${index}`,
      from: { blockId: `src${index}`, port: 'y' },
      to: { blockId: 'inst', port: input.id },
    })
  })
  blocks.push({
    id: 'inst',
    type: 'component',
    name: 'inst',
    position: { x: 400, y: 0 },
    params: { componentId, ...params },
  })
  const project: Project = {
    version: 1,
    meta: { name: 'template', createdAt: '', updatedAt: '' },
    global: { tickRate: TICK_RATE, mode: 'max' },
    blocks,
    connections,
    components: collectComponentDependencies(preset, builtinComponents),
  }
  const { simulation, issues } = compileProject(project)
  expect(issues.filter((issue) => issue.severity === 'error')).toEqual([])
  if (!simulation) {
    throw new Error(issues.map((issue) => issue.message).join('; '))
  }
  return simulation
}

function sourceValue(simulation: Simulation, index: number): number {
  const block = simulation.blocks.find((entry) => entry.id === `src${index}`)
  if (!block) {
    throw new Error(`缺少输入块 src${index}`)
  }
  return block.outputValues[0]
}

function componentOutput(simulation: Simulation, portId: string): number {
  const block = simulation.blocks.find(
    (entry) => entry.type === 'componentOutput' && entry.params.portId === portId,
  )
  if (!block) {
    throw new Error(`缺少组件输出 ${portId}`)
  }
  return block.outputValues[0]
}

describe('内置函数库与 learning/template 对齐', () => {
  it('滑动平均累加和保持未截断，输出限幅不会卡死', () => {
    const runner = createModule('builtin.module.sliding', {
      out_min: 0,
      out_max: 1,
      initial_value: 0,
    })
    const reference = new RefSliding(0, 1, 0)
    const samples = [2, 2, 2, 2, 2, 0, 0, 0, 0, 0, 0.5, 0.5, 0.5, 0.5, 0.5]
    for (const sample of samples) {
      const actual = runner.call('update', sample)
      expect(actual).toBeCloseTo(reference.update(sample), 12)
    }
    expect(runner.call('reset', 0.25)).toBeCloseTo(0.25, 12)
  })

  it('一阶低通函数对象与 dsp/lpf 逐拍一致', () => {
    const runner = createModule('builtin.module.lpf', {
      cutoff_freq: 100,
      out_min: -0.5,
      out_max: 0.5,
      initial_value: 0.2,
    })
    const reference = new RefLpf(TICK_RATE, 100, -0.5, 0.5, 0.2)
    for (let tick = 0; tick < 400; tick += 1) {
      const sample = Math.sin((2 * Math.PI * 50 * tick) / TICK_RATE)
      expect(runner.call('update', sample)).toBeCloseTo(reference.update(sample), 12)
    }
    expect(runner.call('reset')).toBeCloseTo(0.2, 12)
  })

  it('二阶陷波函数对象与 dsp/notch 逐拍一致', () => {
    const runner = createModule('builtin.module.notch', {
      freq: 50,
      q: 30,
      initial_value: 0,
    })
    const reference = new RefNotch(TICK_RATE, 50, 30, 0)
    for (let tick = 0; tick < 400; tick += 1) {
      const sample = Math.sin((2 * Math.PI * 50 * tick) / TICK_RATE) + 0.2
      expect(runner.call('update', sample)).toBeCloseTo(reference.update(sample), 12)
    }
  })

  it('Goertzel 函数对象与 dsp/goertzel 逐拍一致', () => {
    const runner = createModule('builtin.module.goertzel', {
      target_freq: 50,
      window_size: 40,
    })
    const reference = new RefGoertzel(TICK_RATE, 50, 40)
    for (let tick = 0; tick < 160; tick += 1) {
      const sample = Math.sin((2 * Math.PI * 50 * tick) / TICK_RATE) + 0.1
      const magnitude = runner.call('update', sample) as number
      const state = runner.call('get') as { magnitude: number; phase: number; ready: number }
      reference.update(sample)
      expect(magnitude).toBeCloseTo(reference.magnitude, 10)
      expect(state.magnitude).toBeCloseTo(reference.magnitude, 10)
      expect(state.phase).toBeCloseTo(reference.phase, 10)
      expect(state.ready).toBe(reference.ready ? 1 : 0)
    }
  })

  it('THD 函数对象与 measure/ac/thd 逐拍一致', () => {
    const runner = createModule('builtin.module.thd', {
      fundamental_freq: 50,
      max_order: 5,
    })
    const reference = new RefThd(TICK_RATE, 50, 5)
    for (let tick = 0; tick < 1200; tick += 1) {
      const time = tick / TICK_RATE
      const sample =
        Math.sin(2 * Math.PI * 50 * time) +
        0.3 * Math.sin(2 * Math.PI * 150 * time) +
        0.1 * Math.sin(2 * Math.PI * 250 * time)
      const thd = runner.call('update', sample) as number
      reference.update(sample)
      const state = runner.call('get') as { fundamental: number; thd: number }
      expect(thd).toBeCloseTo(reference.thd, 10)
      expect(state.fundamental).toBeCloseTo(reference.fundamental, 10)
      expect(state.thd).toBeCloseTo(reference.thd, 10)
      expect(runner.call('dataReady')).toBe(reference.dataReady())
    }
  })

  it('阈值保护函数对象与 control/common/protect 逐拍一致，trip_count=0 按 1 处理', () => {
    const runner = createModule('builtin.module.protect', {
      over_threshold: 1,
      under_threshold: -1,
      hysteresis: 0.2,
      trip_count: 2,
    })
    const reference = new RefProtect(1, -1, 0.2, 2)
    const samples = [0, 1.1, 0.95, 1.05, 1.2, -0.9, -1.1, -0.95, -1.05, 0, 2, 2, 0]
    for (const sample of samples) {
      expect(runner.call('update', sample)).toBeUndefined()
      const actual = runner.call('get') as {
        over: number
        under: number
        tripped: number
      }
      reference.update(sample)
      expect(actual.over).toBe(reference.over)
      expect(actual.under).toBe(reference.under)
      expect(actual.tripped).toBe(reference.tripped)
    }
    const immediate = createModule('builtin.module.protect', {
      over_threshold: 1,
      under_threshold: -1,
      hysteresis: 0.2,
      trip_count: 0,
    })
    immediate.call('update', 1.5)
    expect((immediate.call('get') as { tripped: number }).tripped).toBe(1)
  })

  it('CV/CC 函数对象与 control/dc/cv_cc 逐拍一致', () => {
    const params = {
      kp_v: 0.5,
      ki_v: 4,
      kp_i: 0.4,
      ki_i: 3,
      switch_margin: 0.2,
      out_min: 0,
      out_max: 1,
      initial_output: 0.1,
    }
    const runner = createModule('builtin.module.cv-cc', params)
    const reference = new RefCvCc(0.5, 4, 0.4, 3, 0.2, 0, 1, 0.1)
    const modes = new Set<number>()
    for (let tick = 0; tick < 400; tick += 1) {
      const time = tick / TICK_RATE
      const vOut = 4.5 + 0.5 * Math.sin(2 * Math.PI * 20 * time)
      const iOut = 1.2 * Math.sin(2 * Math.PI * 50 * time)
      const output = runner.call('update', vOut, iOut, 5, 1) as number
      expect(output).toBeCloseTo(reference.update(vOut, iOut, 5, 1), 12)
      const state = runner.call('get') as { out: number; mode: number }
      expect(state.out).toBeCloseTo(output, 12)
      modes.add(state.mode)
    }
    expect([...modes].sort()).toEqual([0, 1])
  })

  it('下垂控制函数对象与 control/ac/droop 逐拍一致', () => {
    const runner = createModule('builtin.module.droop', {
      freq_noload: 50,
      amp_noload: 10,
      m: 0.01,
      n: 0.02,
      filter_cutoff: 20,
    })
    const reference = new RefDroop(TICK_RATE, 50, 10, 0.01, 0.02, 20)
    for (let tick = 0; tick < 600; tick += 1) {
      const time = tick / TICK_RATE
      const p = 12 * Math.sin(2 * Math.PI * 20 * time)
      const q = 5 * Math.sin(2 * Math.PI * 10 * time)
      expect(runner.call('update', p, q)).toBeUndefined()
      const actual = runner.call('get') as { freq: number; amplitude: number }
      reference.update(p, q)
      expect(actual.freq).toBeCloseTo(reference.freq, 12)
      expect(actual.amplitude).toBeCloseTo(reference.amplitude, 12)
    }
    expect(runner.call('reset')).toBeUndefined()
    const reset = runner.call('get') as { freq: number; amplitude: number }
    expect(reset.freq).toBe(50)
    expect(reset.amplitude).toBe(10)
  })
})

describe('内置组件库与 learning/template 对齐', () => {
  it('滑动平均组件累加和未截断，与模板参考逐拍一致', () => {
    const simulation = createComponentSimulation(
      'builtin.diansai-sliding',
      [{ waveform: 'sine', amplitude: 2, frequency: 50 }],
      { out_min: -1, out_max: 1, initial_value: 0 },
    )
    const reference = new RefSliding(-1, 1, 0)
    for (let tick = 0; tick < 600; tick += 1) {
      simulation.advance(1)
      const x = sourceValue(simulation, 0)
      expect(componentOutput(simulation, 'out')).toBeCloseTo(reference.update(x), 10)
    }
  })

  it('一阶低通与二阶陷波组件与模板参考逐拍一致', () => {
    const lpfSimulation = createComponentSimulation(
      'builtin.diansai-lpf',
      [{ waveform: 'sine', amplitude: 1, frequency: 50 }],
      { cutoff_freq: 100, out_min: -0.5, out_max: 0.5, initial_value: 0.25 },
    )
    const lpfReference = new RefLpf(TICK_RATE, 100, -0.5, 0.5, 0.25)
    for (let tick = 0; tick < 400; tick += 1) {
      lpfSimulation.advance(1)
      const x = sourceValue(lpfSimulation, 0)
      expect(componentOutput(lpfSimulation, 'out')).toBeCloseTo(lpfReference.update(x), 10)
    }

    const notchSimulation = createComponentSimulation(
      'builtin.diansai-notch',
      [{ waveform: 'sine', amplitude: 1, frequency: 50 }],
      { freq: 50, q: 30, initial_value: 0 },
    )
    const notchReference = new RefNotch(TICK_RATE, 50, 30, 0)
    for (let tick = 0; tick < 400; tick += 1) {
      notchSimulation.advance(1)
      const x = sourceValue(notchSimulation, 0)
      expect(componentOutput(notchSimulation, 'out')).toBeCloseTo(notchReference.update(x), 10)
    }
  })

  it('Goertzel 与 THD 组件与模板参考逐拍一致', () => {
    const goertzelSimulation = createComponentSimulation(
      'builtin.diansai-goertzel',
      [{ waveform: 'sine', amplitude: 1, frequency: 50 }],
      { target_freq: 50, window_size: 40 },
    )
    const goertzelReference = new RefGoertzel(TICK_RATE, 50, 40, Math.atan2)
    for (let tick = 0; tick < 160; tick += 1) {
      goertzelSimulation.advance(1)
      const sample = sourceValue(goertzelSimulation, 0)
      goertzelReference.update(sample)
      expect(componentOutput(goertzelSimulation, 'magnitude')).toBeCloseTo(
        goertzelReference.magnitude,
        10,
      )
      expect(componentOutput(goertzelSimulation, 'phase')).toBeCloseTo(goertzelReference.phase, 10)
      expect(componentOutput(goertzelSimulation, 'ready')).toBe(goertzelReference.ready ? 1 : 0)
    }

    const thdSimulation = createComponentSimulation(
      'builtin.diansai-thd',
      [{ waveform: 'sine', amplitude: 1, frequency: 50 }],
      { fundamental_freq: 50, max_order: 5 },
    )
    const thdReference = new RefThd(TICK_RATE, 50, 5)
    let readyPulses = 0
    for (let tick = 0; tick < 1200; tick += 1) {
      thdSimulation.advance(1)
      const sample = sourceValue(thdSimulation, 0)
      // 组件相位使用基本块 atan2/Math.atan2；THD 只读取幅值，与模板一致。
      thdReference.update(sample)
      expect(componentOutput(thdSimulation, 'fundamental')).toBeCloseTo(thdReference.fundamental, 8)
      expect(componentOutput(thdSimulation, 'thd')).toBeCloseTo(thdReference.thd, 8)
      const pulse = componentOutput(thdSimulation, 'data_ready')
      if (pulse >= 0.5) {
        readyPulses += 1
      }
      // 模板每个基波周期 data_ready 只置位一次；组件输出单 tick 脉冲。
      if (tick > 0 && tick % 400 === 0) {
        expect(pulse).toBe(0)
      }
    }
    expect(readyPulses).toBe(3)
    // 纯 50 Hz 正弦：基波幅值约为 1，THD 约为 0。
    expect(componentOutput(thdSimulation, 'fundamental')).toBeCloseTo(1, 2)
    expect(componentOutput(thdSimulation, 'thd')).toBeLessThan(0.02)
  })

  it('阈值保护组件与模板参考逐拍一致', () => {
    const simulation = createComponentSimulation(
      'builtin.diansai-protect',
      [{ waveform: 'sine', amplitude: 1.5, frequency: 50 }],
      { over_threshold: 1, under_threshold: -1, hysteresis: 0.2, trip_count: 2 },
    )
    const reference = new RefProtect(1, -1, 0.2, 2)
    for (let tick = 0; tick < 400; tick += 1) {
      simulation.advance(1)
      reference.update(sourceValue(simulation, 0))
      expect(componentOutput(simulation, 'over')).toBe(reference.over)
      expect(componentOutput(simulation, 'under')).toBe(reference.under)
      expect(componentOutput(simulation, 'tripped')).toBe(reference.tripped)
    }
    expect(componentOutput(simulation, 'tripped')).toBe(1)
    simulation.advance(400)
    expect(componentOutput(simulation, 'tripped')).toBe(1)
  })

  it('一阶低通组件阶跃响应符合 α=1−exp(−2πfc/fs)', () => {
    const simulation = createComponentSimulation(
      'builtin.diansai-lpf',
      [{ waveform: 'dc', amplitude: 1 }],
      { cutoff_freq: 100, out_min: -10, out_max: 10, initial_value: 0 },
    )
    const alpha = 1 - Math.exp((-TEMPLATE_TWO_PI * 100) / TICK_RATE)
    simulation.advance(1)
    expect(componentOutput(simulation, 'out')).toBeCloseTo(alpha, 10)
    simulation.advance(1999)
    expect(componentOutput(simulation, 'out')).toBeCloseTo(1, 3)
  })

  it('二阶陷波组件抑制 50 Hz 并直通直流', () => {
    const notch = createComponentSimulation(
      'builtin.diansai-notch',
      [{ waveform: 'sine', amplitude: 1, frequency: 50 }],
      { freq: 50, q: 5, initial_value: 0 },
    )
    notch.advance(6000)
    let maxLate = 0
    for (let tick = 0; tick < 400; tick += 1) {
      notch.advance(1)
      maxLate = Math.max(maxLate, Math.abs(componentOutput(notch, 'out')))
    }
    expect(maxLate).toBeLessThan(0.01)

    const dc = createComponentSimulation(
      'builtin.diansai-notch',
      [{ waveform: 'dc', amplitude: 2 }],
      { freq: 50, q: 5, initial_value: 0 },
    )
    dc.advance(6000)
    expect(componentOutput(dc, 'out')).toBeCloseTo(2, 2)
  })

  it('Goertzel 组件整周期 50 Hz 幅值约为 1 且每窗口输出一次 ready', () => {
    const simulation = createComponentSimulation(
      'builtin.diansai-goertzel',
      [{ waveform: 'sine', amplitude: 1, frequency: 50 }],
      { target_freq: 50, window_size: 400 },
    )
    let pulses = 0
    for (let tick = 0; tick < 800; tick += 1) {
      simulation.advance(1)
      if (componentOutput(simulation, 'ready') >= 0.5) {
        pulses += 1
      }
    }
    expect(pulses).toBe(2)
    expect(componentOutput(simulation, 'magnitude')).toBeCloseTo(1, 2)
  })

  it('下垂组件直流稳态满足 f=f0−mP、V=V0−nQ', () => {
    const simulation = createComponentSimulation(
      'builtin.diansai-droop',
      [
        { waveform: 'dc', amplitude: 100 },
        { waveform: 'dc', amplitude: 50 },
      ],
      {
        freq_noload: 50,
        amp_noload: 10,
        m: 0.01,
        n: 0.02,
        filter_cutoff: 20,
      },
    )
    simulation.advance(2000)
    expect(componentOutput(simulation, 'freq')).toBeCloseTo(49, 3)
    expect(componentOutput(simulation, 'amplitude')).toBeCloseTo(9, 3)
  })

  it('CV/CC 与下垂组件与模板参考逐拍一致', () => {
    const cvSimulation = createComponentSimulation(
      'builtin.diansai-cv-cc',
      [
        { waveform: 'dc', amplitude: 4.5 },
        { waveform: 'sine', amplitude: 1.2, frequency: 50 },
        { waveform: 'dc', amplitude: 5 },
        { waveform: 'dc', amplitude: 1 },
      ],
      {
        kp_v: 0.5,
        ki_v: 4,
        kp_i: 0.4,
        ki_i: 3,
        switch_margin: 0.2,
        out_min: 0,
        out_max: 1,
        initial_output: 0.1,
      },
    )
    const cvReference = new RefCvCc(0.5, 4, 0.4, 3, 0.2, 0, 1, 0.1)
    for (let tick = 0; tick < 400; tick += 1) {
      cvSimulation.advance(1)
      const expected = cvReference.update(
        sourceValue(cvSimulation, 0),
        sourceValue(cvSimulation, 1),
        sourceValue(cvSimulation, 2),
        sourceValue(cvSimulation, 3),
      )
      expect(componentOutput(cvSimulation, 'out')).toBeCloseTo(expected, 10)
    }

    const droopSimulation = createComponentSimulation(
      'builtin.diansai-droop',
      [
        { waveform: 'sine', amplitude: 12, frequency: 20 },
        { waveform: 'sine', amplitude: 5, frequency: 10 },
      ],
      {
        freq_noload: 50,
        amp_noload: 10,
        m: 0.01,
        n: 0.02,
        filter_cutoff: 20,
      },
    )
    const droopReference = new RefDroop(TICK_RATE, 50, 10, 0.01, 0.02, 20)
    for (let tick = 0; tick < 600; tick += 1) {
      droopSimulation.advance(1)
      const p = sourceValue(droopSimulation, 0)
      const q = sourceValue(droopSimulation, 1)
      droopReference.update(p, q)
      expect(componentOutput(droopSimulation, 'freq')).toBeCloseTo(droopReference.freq, 10)
      expect(componentOutput(droopSimulation, 'amplitude')).toBeCloseTo(
        droopReference.amplitude,
        10,
      )
    }
  })
})
