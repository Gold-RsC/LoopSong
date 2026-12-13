import { describe, it } from 'vitest'
import { builtinComponents } from '../../src/components/presets'
import { compileProject } from '../../src/engine/compile'
import { PidController } from '../../src/engine/controllers/pid'
import { ResonantController } from '../../src/engine/controllers/resonant'
import type { Simulation } from '../../src/engine/simulation'
import type { BlockInstance, Connection, Project } from '../../src/schema/project'

const TICK_RATE = 20000
const TWO_PI = 3.1415926 * 2

function clamp(value: number, minimum: number, maximum: number): number {
  return value < minimum ? minimum : value > maximum ? maximum : value
}

class RefPI {
  private previousError = 0
  private output: number

  constructor(
    private kp: number,
    private ki: number,
    private outMin: number,
    private outMax: number,
    initialOutput: number,
  ) {
    this.output = initialOutput
  }

  update(error: number): number {
    const delta = this.kp * (error - this.previousError) + this.ki * error
    this.previousError = error
    this.output = clamp(this.output + delta, this.outMin, this.outMax)
    return this.output
  }
}

class RefSecondDifferencePid {
  private previousError = 0
  private previousPreviousError = 0
  private count = 0
  private output: number

  constructor(
    private readonly kp: number,
    private readonly ki: number,
    private readonly kd: number,
    private readonly outMin: number,
    private readonly outMax: number,
    initialOutput: number,
  ) {
    this.output = initialOutput
  }

  update(error: number): number {
    let delta = this.kp * (error - this.previousError) + this.ki * error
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
}

class RefQPR {
  private b0: number
  private b2: number
  private a1: number
  private a2: number
  private e1 = 0
  private e2 = 0
  private r1 = 0
  private r2 = 0

  constructor(
    private kp: number,
    kr: number,
    f0: number,
    wcHz: number,
    sampleFreq: number,
    private outMin: number,
    private outMax: number,
  ) {
    const k = 2 * sampleFreq
    const w0 = TWO_PI * f0
    const wc = TWO_PI * wcHz
    const denominator = k * k + 2 * wc * k + w0 * w0
    this.b0 = (2 * kr * wc * k) / denominator
    this.b2 = -this.b0
    this.a1 = (2 * (w0 * w0 - k * k)) / denominator
    this.a2 = (k * k - 2 * wc * k + w0 * w0) / denominator
  }

  update(error: number): number {
    const resonance = this.b0 * error + this.b2 * this.e2 - this.a1 * this.r1 - this.a2 * this.r2
    this.e2 = this.e1
    this.e1 = error
    this.r2 = this.r1
    this.r1 = resonance
    return clamp(this.kp * error + resonance, this.outMin, this.outMax)
  }
}

function block(id: string, type: string, params: Record<string, unknown> = {}): BlockInstance {
  return {
    id,
    type,
    name: id,
    position: { x: 0, y: 0 },
    params,
    trigger: { period: 1, offset: 0, priority: 0 },
  }
}

function connection(id: string, from: [string, string], to: [string, string]): Connection {
  return { id, from: { blockId: from[0], port: from[1] }, to: { blockId: to[0], port: to[1] } }
}

function createSimulation(
  componentId: string,
  instanceParams: Record<string, unknown>,
): Simulation {
  const preset = builtinComponents.find((entry) => entry.id === componentId)
  if (!preset) {
    throw new Error(`缺少组件 ${componentId}`)
  }
  const blocks: BlockInstance[] = [
    block('r', 'function', {
      waveform: 'sine',
      amplitude: 1,
      frequency: 50,
      phase: 0,
      offset: 0,
    }),
    block('y', 'function', {
      waveform: 'sine',
      amplitude: 0.4,
      frequency: 50,
      phase: 0.7,
      offset: 0,
    }),
    block('inst', 'component', { componentId, ...instanceParams }),
  ]
  const connections: Connection[] = [
    connection('c1', ['r', 'y'], ['inst', 'r']),
    connection('c2', ['y', 'y'], ['inst', 'y']),
  ]
  const project: Project = {
    version: 1,
    meta: { name: 'controller-components', createdAt: '', updatedAt: '' },
    global: { tickRate: TICK_RATE, mode: 'max' },
    blocks,
    connections,
    components: [preset],
  }
  const { simulation, issues } = compileProject(project)
  if (!simulation) {
    throw new Error(issues.map((issue) => issue.message).join('; '))
  }
  return simulation
}

function output(simulation: Simulation, name = '输出 u'): number {
  const target = simulation.blocks.find((entry) => entry.name === name)
  if (!target) {
    throw new Error(`缺少输出块 ${name}`)
  }
  return target.outputValues[0]
}

function expectClose(actual: number, expected: number, label: string, tolerance = 1e-9): void {
  const difference = Math.abs(actual - expected)
  if (difference > tolerance) {
    throw new Error(`${label} 不一致：实际 ${actual}，参考 ${expected}，差值 ${difference}`)
  }
}

function samples(tick: number): { r: number; y: number; error: number } {
  const time = tick / TICK_RATE
  const r = Math.sin(2 * Math.PI * 50 * time)
  const y = 0.4 * Math.sin(2 * Math.PI * 50 * time + 0.7)
  return { r, y, error: r - y }
}

describe('控制器组件', () => {
  it('PI 组件与模板 PI_Update 逐 tick 一致', () => {
    const simulation = createSimulation('builtin.diansai-pi', {
      kp: 0.05,
      ki: 0.001,
      out_min: -2,
      out_max: 2,
      initial_output: 0,
    })
    const reference = new RefPI(0.05, 0.001, -2, 2, 0)
    for (let tick = 0; tick < 8000; tick += 1) {
      simulation.advance(1)
      const { error } = samples(tick)
      expectClose(output(simulation), reference.update(error), `tick ${tick}`)
    }
  })

  it('P 组件为位置式 Kp·e 并限幅', () => {
    const simulation = createSimulation('builtin.diansai-p', {
      kp: 3,
      out_min: -1,
      out_max: 1,
    })
    const pid = new PidController(
      { kp: 3, outMin: -1, outMax: 1, initialOutput: 0, ffEnabled: false },
      false,
    )
    for (let tick = 0; tick < 2000; tick += 1) {
      simulation.advance(1)
      const { error, y } = samples(tick)
      expectClose(output(simulation), pid.step(error, y, 0, 1 / TICK_RATE), `tick ${tick}`)
    }
  })

  it('PD / PID 组件与模板二阶差分实现逐 tick 一致', () => {
    const cases = [
      {
        id: 'builtin.diansai-pd',
        params: {
          kp: 1,
          kd: 0.001,
          out_min: -10,
          out_max: 10,
          initial_output: 0,
        },
        reference: new RefSecondDifferencePid(1, 0, 0.001, -10, 10, 0),
      },
      {
        id: 'builtin.diansai-pid',
        params: {
          kp: 1,
          ki: 50,
          kd: 0.001,
          out_min: -10,
          out_max: 10,
          initial_output: 0,
        },
        reference: new RefSecondDifferencePid(1, 50, 0.001, -10, 10, 0),
      },
    ]

    for (const entry of cases) {
      const simulation = createSimulation(entry.id, entry.params)
      for (let tick = 0; tick < 4000; tick += 1) {
        simulation.advance(1)
        const { error } = samples(tick)
        expectClose(output(simulation), entry.reference.update(error), `tick ${tick}`)
      }
    }
  })

  it('PR / QPR 组件与模板谐振实现逐 tick 一致', () => {
    const prSimulation = createSimulation('builtin.diansai-pr', {
      kp: 0,
      kr: 10,
      f0: 50,
      out_min: -1,
      out_max: 1,
    })
    const prNative = new ResonantController(
      { kp: 0, kr: 10, f0: 50, wc: 5, outMin: -1, outMax: 1, ffEnabled: false },
      'pr',
      TICK_RATE,
      1,
    )
    for (let tick = 0; tick < 4000; tick += 1) {
      prSimulation.advance(1)
      const { error } = samples(tick)
      expectClose(output(prSimulation), prNative.step(error, 0), `PR tick ${tick}`, 1e-5)
    }

    const qprSimulation = createSimulation('builtin.diansai-qpr', {
      kp: 0,
      kr: 10,
      f0: 50,
      wc: 5,
      out_min: -1,
      out_max: 1,
    })
    const qprReference = new RefQPR(0, 10, 50, 5, TICK_RATE, -1, 1)
    for (let tick = 0; tick < 4000; tick += 1) {
      qprSimulation.advance(1)
      const { error } = samples(tick)
      expectClose(output(qprSimulation), qprReference.update(error), `QPR tick ${tick}`, 1e-7)
    }
  })
})
