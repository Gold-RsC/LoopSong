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

function createSimulation(windowSize: number): Simulation {
  const preset = builtinComponents.find((component) => component.id === 'builtin.diansai-dc-meter')
  if (!preset) {
    throw new Error('缺少 DC Meter 组件')
  }
  const project: Project = {
    version: 1,
    meta: { name: 'dc-meter', createdAt: '', updatedAt: '' },
    global: { tickRate: TICK_RATE, mode: 'max' },
    blocks: [
      block('sample', 'function', {
        waveform: 'sine',
        amplitude: 1,
        frequency: 50,
        phase: 0,
        offset: 0,
      }),
      block('inst', 'component', { componentId: preset.id, window_size: windowSize }),
    ],
    connections: [connection('c1', ['sample', 'y'], ['inst', 'in1'])],
    components: [preset],
  }
  const { simulation, issues } = compileProject(project)
  if (!simulation) {
    throw new Error(issues.map((issue) => issue.message).join('; '))
  }
  return simulation
}

function outputOf(simulation: Simulation, portId: string): number {
  const target = simulation.blocks.find(
    (entry) => entry.type === 'componentOutput' && entry.params.portId === portId,
  )
  if (!target) {
    throw new Error(`缺少输出 ${portId}`)
  }
  return target.outputValues[0]
}

class RefDcMeter {
  private count = 0
  private average = 0
  private min = 0
  private max = 0
  outAverage = 0
  outRipple = 0
  outMin = 0
  outMax = 0
  ready = false

  constructor(private readonly windowSize: number) {}

  update(sample: number): void {
    if (this.count === 0) {
      this.min = sample
      this.max = sample
    } else {
      this.min = Math.min(this.min, sample)
      this.max = Math.max(this.max, sample)
    }
    this.count += 1
    this.average += (sample - this.average) / this.count

    if (this.windowSize === 0) {
      this.outAverage = this.average
      this.outMin = this.min
      this.outMax = this.max
      this.outRipple = this.max - this.min
      this.ready = true
      return
    }

    this.ready = false
    if (this.count >= this.windowSize) {
      this.outAverage = this.average
      this.outMin = this.min
      this.outMax = this.max
      this.outRipple = this.max - this.min
      this.ready = true
      this.average = 0
      this.min = 0
      this.max = 0
      this.count = 0
    }
  }
}

function sampleAt(tick: number): number {
  return Math.sin(TWO_PI * (50 * (tick / TICK_RATE)))
}

function expectMatch(simulation: Simulation, reference: RefDcMeter, label: string): void {
  expect(outputOf(simulation, 'out1'), `${label} average`).toBeCloseTo(reference.outAverage, 12)
  expect(outputOf(simulation, 'out2'), `${label} ripple`).toBeCloseTo(reference.outRipple, 12)
  expect(outputOf(simulation, 'out3'), `${label} min`).toBeCloseTo(reference.outMin, 12)
  expect(outputOf(simulation, 'out4'), `${label} max`).toBeCloseTo(reference.outMax, 12)
  expect(outputOf(simulation, 'out5'), `${label} ready`).toBe(reference.ready ? 1 : 0)
}

describe('DC Meter 组件', () => {
  it('有限窗口与模板逐 tick 一致', () => {
    const windowSize = 40
    const simulation = createSimulation(windowSize)
    const reference = new RefDcMeter(windowSize)
    for (let tick = 0; tick < 400; tick += 1) {
      reference.update(sampleAt(tick))
      simulation.advance(1)
      expectMatch(simulation, reference, `tick ${tick}`)
    }
  })

  it('无限窗口逐点更新，data_ready 每 tick 为高', () => {
    const simulation = createSimulation(0)
    const reference = new RefDcMeter(0)
    for (let tick = 0; tick < 200; tick += 1) {
      reference.update(sampleAt(tick))
      simulation.advance(1)
      expectMatch(simulation, reference, `tick ${tick}`)
      expect(outputOf(simulation, 'out5')).toBe(1)
    }
  })
})
