import { describe, expect, it } from 'vitest'
import { builtinComponents } from '../../src/components/presets'
import { compileProject } from '../../src/engine/compile'
import type { Simulation } from '../../src/engine/simulation'
import type { BlockInstance, Connection, Project } from '../../src/schema/project'

const TICK_RATE = 20000
const TWO_PI = Math.PI * 2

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
  step: number,
  minDuty: number,
  maxDuty: number,
  period: number,
): Simulation {
  const preset = builtinComponents.find((component) => component.id === 'builtin.diansai-mppt')
  if (!preset) {
    throw new Error('缺少 MPPT 组件')
  }
  const project: Project = {
    version: 1,
    meta: { name: 'mppt', createdAt: '', updatedAt: '' },
    global: { tickRate: TICK_RATE, mode: 'max' },
    blocks: [
      block('voltage', 'function', {
        waveform: 'sine',
        amplitude: 5,
        frequency: 50,
        phase: 0,
        offset: 0,
      }),
      block('current', 'function', {
        waveform: 'sine',
        amplitude: 1,
        frequency: 50,
        phase: 0.3,
        offset: 0,
      }),
      block('inst', 'component', {
        componentId: preset.id,
        step,
        min_duty: minDuty,
        max_duty: maxDuty,
        period,
      }),
    ],
    connections: [
      connection('c1', ['voltage', 'y'], ['inst', 'v']),
      connection('c2', ['current', 'y'], ['inst', 'i']),
    ],
    components: [preset],
  }
  const { simulation, issues } = compileProject(project)
  if (!simulation) {
    throw new Error(issues.map((issue) => issue.message).join('; '))
  }
  return simulation
}

function outputOf(simulation: Simulation): number {
  const target = simulation.blocks.find(
    (entry) => entry.type === 'componentOutput' && entry.params.portId === 'd',
  )
  if (!target) {
    throw new Error('缺少 MPPT 占空比输出')
  }
  return target.outputValues[0]
}

class RefMppt {
  duty: number
  private direction = 1
  private previousPower = 0
  private count = 0

  constructor(
    private readonly step: number,
    private readonly minDuty: number,
    private readonly maxDuty: number,
    private readonly period: number,
  ) {
    this.duty = minDuty
  }

  update(voltage: number, current: number): number {
    const power = voltage * current
    this.count += 1
    if (this.count >= this.period) {
      this.count = 0
      if (power < this.previousPower) {
        this.direction = -this.direction
      }
      this.duty += this.direction * this.step
      this.duty = Math.min(this.maxDuty, Math.max(this.minDuty, this.duty))
      this.previousPower = power
    }
    return this.duty
  }
}

function voltageAt(tick: number): number {
  return 5 * Math.sin(TWO_PI * (50 * (tick / TICK_RATE)))
}

function currentAt(tick: number): number {
  return Math.sin(TWO_PI * (50 * (tick / TICK_RATE) + 0.3 / TWO_PI))
}

describe('MPPT 扰动观察法组件', () => {
  it('逐 tick 与模板 MPPT_Update 一致', () => {
    const step = 0.03
    const minDuty = 0
    const maxDuty = 1
    const period = 7
    const simulation = createSimulation(step, minDuty, maxDuty, period)
    const reference = new RefMppt(step, minDuty, maxDuty, period)

    for (let tick = 0; tick < 500; tick += 1) {
      reference.update(voltageAt(tick), currentAt(tick))
      simulation.advance(1)
      expect(outputOf(simulation)).toBeCloseTo(reference.duty, 12)
    }
  })

  it('占空比限幅在 min_duty / max_duty 内', () => {
    const simulation = createSimulation(0.2, 0.1, 0.35, 3)
    for (let tick = 0; tick < 300; tick += 1) {
      simulation.advance(1)
      expect(outputOf(simulation)).toBeGreaterThanOrEqual(0.1)
      expect(outputOf(simulation)).toBeLessThanOrEqual(0.35)
    }
  })
})
