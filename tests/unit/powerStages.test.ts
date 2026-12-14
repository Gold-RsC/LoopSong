import { describe, expect, it } from 'vitest'
import { collectComponentDependencies } from '../../src/components/definitions'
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
  return {
    id,
    from: { blockId: from[0], port: from[1] },
    to: { blockId: to[0], port: to[1] },
  }
}

function runStage(
  componentId: string,
  inputs: { d: number; vin: number },
  params: Record<string, unknown> = {},
  seconds = 0.6,
): Simulation {
  const preset = builtinComponents.find((entry) => entry.id === componentId)
  if (!preset) {
    throw new Error(`缺少组件 ${componentId}`)
  }
  const project: Project = {
    version: 1,
    meta: { name: 'power-stage', createdAt: '', updatedAt: '' },
    global: { tickRate: TICK_RATE, mode: 'max' },
    blocks: [
      block('d', 'constant', { value: inputs.d }),
      block('vin', 'constant', { value: inputs.vin }),
      block('inst', 'component', { componentId, ...params }),
    ],
    connections: [
      connection('cd', ['d', 'v'], ['inst', 'd']),
      connection('cvin', ['vin', 'v'], ['inst', 'vin']),
    ],
    components: collectComponentDependencies(preset, builtinComponents),
  }
  const { simulation, issues } = compileProject(project)
  if (!simulation) {
    throw new Error(issues.map((issue) => issue.message).join('; '))
  }
  simulation.advance(Math.round(TICK_RATE * seconds))
  return simulation
}

function stageOutput(simulation: Simulation, portId: string): number {
  const target = simulation.blocks.find(
    (entry) => entry.type === 'componentOutput' && entry.params.portId === portId,
  )
  if (!target) {
    throw new Error(`缺少输出 ${portId}`)
  }
  return target.outputValues[0]
}

describe('功率级开关电路组件', () => {
  it('半桥 Buck 稳态输出与 KCL/KVL 电流关系', () => {
    const simulation = runStage(
      'builtin.diansai-half-bridge-buck',
      {
        d: 0.5,
        vin: 24,
      },
      { dead_time: 0 },
    )
    expect(stageOutput(simulation, 'v_out')).toBeCloseTo(12, 1)
    expect(stageOutput(simulation, 'i_L')).toBeCloseTo(1.2, 2)
    expect(stageOutput(simulation, 'i_load')).toBeCloseTo(1.2, 2)
    expect(stageOutput(simulation, 'i_in')).toBeCloseTo(0.6, 2)
    expect(stageOutput(simulation, 'i_C')).toBeCloseTo(0, 2)
  })

  it('半桥 Boost 升压并输出电感 / 电容电流', () => {
    const simulation = runStage(
      'builtin.diansai-half-bridge-boost',
      {
        d: 0.5,
        vin: 12,
      },
      { dead_time: 0 },
      1,
    )
    expect(stageOutput(simulation, 'v_out')).toBeCloseTo(24, 1)
    expect(stageOutput(simulation, 'i_L')).toBeCloseTo(0.96, 2)
    expect(stageOutput(simulation, 'i_load')).toBeCloseTo(0.48, 2)
    expect(stageOutput(simulation, 'i_in')).toBeCloseTo(0.96, 2)
    expect(stageOutput(simulation, 'i_C')).toBeCloseTo(0, 2)
  })

  it('四管 Buck-Boost 在 d=0.5 时输出等于输入', () => {
    const simulation = runStage(
      'builtin.diansai-four-switch-buck-boost',
      {
        d: 0.5,
        vin: 12,
      },
      { dead_time: 0 },
      1,
    )
    expect(stageOutput(simulation, 'v_out')).toBeCloseTo(12, 1)
    expect(stageOutput(simulation, 'i_L')).toBeCloseTo(0.48, 2)
    expect(stageOutput(simulation, 'i_load')).toBeCloseTo(0.24, 2)
    expect(stageOutput(simulation, 'i_in')).toBeCloseTo(0.24, 2)
    expect(stageOutput(simulation, 'i_C')).toBeCloseTo(0, 2)
  })

  it('全桥单相逆变按差分占空比输出桥臂与负载电压', () => {
    const simulation = runStage(
      'builtin.diansai-full-bridge-inverter',
      {
        d: 0.75,
        vin: 48,
      },
      { dead_time: 0 },
    )
    expect(stageOutput(simulation, 'v_bridge')).toBeCloseTo(24, 1)
    expect(stageOutput(simulation, 'v_out')).toBeCloseTo(24, 1)
    expect(stageOutput(simulation, 'i_L')).toBeCloseTo(2, 2)
    expect(stageOutput(simulation, 'i_load')).toBeCloseTo(2, 2)
    expect(stageOutput(simulation, 'i_in')).toBeCloseTo(1, 2)
    expect(stageOutput(simulation, 'i_C')).toBeCloseTo(0, 2)
  })

  it('死区降低正电流下的 Buck 有效占空比和输出电压', () => {
    const noDeadTime = runStage(
      'builtin.diansai-half-bridge-buck',
      {
        d: 0.5,
        vin: 24,
      },
      { dead_time: 0 },
    )
    const withDeadTime = runStage(
      'builtin.diansai-half-bridge-buck',
      {
        d: 0.5,
        vin: 24,
      },
      { dead_time: 0.5, fsw: 20000 },
    )
    expect(stageOutput(noDeadTime, 'v_out')).toBeCloseTo(12, 1)
    expect(stageOutput(withDeadTime, 'v_out')).toBeCloseTo(11.76, 1)
    expect(stageOutput(noDeadTime, 'v_out') - stageOutput(withDeadTime, 'v_out')).toBeGreaterThan(
      0.1,
    )
  })

  it('空载模式固定负载电流为 0', () => {
    const simulation = runStage(
      'builtin.diansai-half-bridge-buck',
      { d: 0.5, vin: 24 },
      { dead_time: 0, no_load: true },
    )
    expect(stageOutput(simulation, 'i_load')).toBe(0)
    for (const port of ['v_out', 'i_L', 'i_C', 'i_load', 'i_in']) {
      expect(Number.isFinite(stageOutput(simulation, port))).toBe(true)
    }
  })

  it('空载模式下 R=0 也不会污染端口输出', () => {
    const simulation = runStage(
      'builtin.diansai-half-bridge-buck',
      { d: 0.5, vin: 24 },
      { dead_time: 0, no_load: true, R: 0 },
    )
    expect(stageOutput(simulation, 'i_load')).toBe(0)
    for (const port of ['v_out', 'i_L', 'i_C', 'i_load', 'i_in']) {
      expect(Number.isFinite(stageOutput(simulation, port))).toBe(true)
    }
  })

  it('极大负载电阻不会产生 NaN / Infinity', () => {
    const simulation = runStage(
      'builtin.diansai-half-bridge-buck',
      { d: 0.5, vin: 24 },
      { dead_time: 0, R: 1e12 },
    )
    expect(Math.abs(stageOutput(simulation, 'i_load'))).toBeLessThan(1e-9)
    for (const port of ['v_out', 'i_L', 'i_C', 'i_load', 'i_in']) {
      expect(Number.isFinite(stageOutput(simulation, port))).toBe(true)
    }
  })
})
