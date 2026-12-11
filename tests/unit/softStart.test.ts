import { describe, expect, it } from 'vitest'
import { builtinComponents } from '../../src/components/presets'
import { compileProject } from '../../src/engine/compile'
import type { Simulation } from '../../src/engine/simulation'
import type { BlockInstance, Connection, Project } from '../../src/schema/project'

const TICK_RATE = 20000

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

function createSimulation(step: number, start: number, waveform = 'square'): Simulation {
  const preset = builtinComponents.find(
    (component) => component.id === 'builtin.diansai-soft-start',
  )
  if (!preset) {
    throw new Error('缺少软启动组件')
  }
  const project: Project = {
    version: 1,
    meta: { name: 'soft-start', createdAt: '', updatedAt: '' },
    global: { tickRate: TICK_RATE, mode: 'max' },
    blocks: [
      block('target', 'function', {
        waveform,
        amplitude: 1,
        frequency: 50,
        phase: 0,
        offset: 0,
      }),
      block('inst', 'component', { componentId: preset.id, step, start }),
    ],
    connections: [connection('c1', ['target', 'y'], ['inst', 'in1'])],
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
    (entry) => entry.type === 'componentOutput' && entry.params.portId === 'out1',
  )
  if (!target) {
    throw new Error('缺少软启动输出')
  }
  return target.outputValues[0]
}

class RefSoftStart {
  value: number

  constructor(
    private readonly step: number,
    start: number,
  ) {
    this.value = start
  }

  update(target: number): number {
    const delta = target - this.value
    if (delta > this.step) {
      this.value += this.step
    } else if (delta < -this.step) {
      this.value -= this.step
    } else {
      this.value = target
    }
    return this.value
  }
}

describe('软启动组件', () => {
  it('逐 tick 与模板 Soft_Start_Update 一致', () => {
    const step = 0.003
    const start = -0.5
    const simulation = createSimulation(step, start)
    const reference = new RefSoftStart(step, start)

    const TWO_PI = Math.PI * 2
    for (let tick = 0; tick < 4000; tick += 1) {
      const time = tick / TICK_RATE
      const target = Math.sin(TWO_PI * (50 * time)) >= 0 ? 1 : -1
      reference.update(target)
      simulation.advance(1)
      expect(outputOf(simulation)).toBeCloseTo(reference.value, 12)
    }
  })

  it('step 为 0 时保持起始值', () => {
    const simulation = createSimulation(0, 0.25)
    simulation.advance(100)
    expect(outputOf(simulation)).toBeCloseTo(0.25, 12)
  })

  it('目标进入一个 step 范围后直接等于目标', () => {
    const simulation = createSimulation(2, 0.3, 'step')
    simulation.advance(1)
    expect(outputOf(simulation)).toBeCloseTo(1, 12)
  })
})
