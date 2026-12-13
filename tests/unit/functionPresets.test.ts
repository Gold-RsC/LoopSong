import { describe, expect, it } from 'vitest'
import { compileProject } from '../../src/engine/compile'
import { PidController } from '../../src/engine/controllers/pid'
import { ResonantController } from '../../src/engine/controllers/resonant'
import type { Simulation } from '../../src/engine/simulation'
import { functionDefaultParams } from '../../src/functions/definitions'
import { builtinFunctions, isBuiltinFunctionId } from '../../src/functions/presets'
import { functionDefinitionSchema, type FunctionDefinition } from '../../src/functions/types'
import type { BlockInstance, Connection, Project } from '../../src/schema/project'

const TICK_RATE = 20000

function sample(id: string): FunctionDefinition {
  const definition = builtinFunctions.find((entry) => entry.id === id)
  if (!definition) {
    throw new Error(`缺少函数示例 ${id}`)
  }
  return definition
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
  return {
    id,
    from: { blockId: from[0], port: from[1] },
    to: { blockId: to[0], port: to[1] },
  }
}

function projectWith(blocks: BlockInstance[], connections: Connection[]): Project {
  return {
    version: 1,
    meta: { name: 'function-presets', createdAt: '', updatedAt: '' },
    global: { tickRate: TICK_RATE, mode: 'max' },
    blocks,
    connections,
    components: [],
  }
}

function compile(project: Project): Simulation {
  const { simulation, issues } = compileProject(project)
  if (!simulation) {
    throw new Error(issues.map((issue) => issue.message).join('; '))
  }
  return simulation
}

function outputOf(simulation: Simulation, id: string, index = 0): number {
  const target = simulation.blocks.find((entry) => entry.id === id)
  if (!target) {
    throw new Error(`缺少块 ${id}`)
  }
  return target.outputValues[index]
}

function generator(id: string, amplitude: number, frequency: number): BlockInstance {
  return block(id, 'function', {
    waveform: 'sine',
    amplitude,
    frequency,
    phase: 0,
    offset: 0,
    duty: 0.5,
  })
}

describe('函数库内置算法示例', () => {
  it('包含正弦分析器、PI 与 QPR，并通过函数定义校验', () => {
    expect(builtinFunctions.map((entry) => entry.name)).toEqual([
      'PI 控制器',
      'QPR 控制器',
      '正弦分析器',
    ])
    for (const definition of builtinFunctions) {
      expect(isBuiltinFunctionId(definition.id)).toBe(true)
      expect(definition.libraryName).toBe('算法示例')
      expect(functionDefinitionSchema.safeParse(definition).success).toBe(true)
      expect(definition.implementation.length).toBeGreaterThan(100)
      expect(definition.bindings.init).toBe('init')
      expect(definition.bindings.reset).toBe('reset')
      expect(definition.bindings.update).toBe('update')
      expect(definition.bindings.trigger).toBe(
        definition.id === 'builtin.fn.sin-analyzer' ? 'dataReady' : undefined,
      )
    }
  })

  it('PI 与模板增量式 PI 逐 tick 一致，并支持复位初值', () => {
    const definition = sample('builtin.fn.pi')
    const params = {
      ...functionDefaultParams(definition),
      kp: 1,
      ki: 2,
      out_min: -100,
      out_max: 100,
      initial_output: 5,
    }
    const simulation = compile(
      projectWith(
        [
          block('r', 'constant', { value: 2 }),
          block('y', 'constant', { value: 0.5 }),
          block('fn', 'userFunction', params),
        ],
        [connection('cr', ['r', 'v'], ['fn', 'r']), connection('cy', ['y', 'v'], ['fn', 'y'])],
      ),
    )
    const reference = new PidController(
      { kp: 1, ki: 2, outMin: -100, outMax: 100, initialOutput: 5 },
      true,
    )
    for (let tick = 0; tick < 200; tick += 1) {
      simulation.advance(1)
      const expected = reference.step(1.5, 0.5, 0, 1 / TICK_RATE)
      expect(outputOf(simulation, 'fn')).toBeCloseTo(expected, 10)
    }
    simulation.reset()
    expect(outputOf(simulation, 'fn')).toBe(5)
  })

  it('QPR 与模板 Tustin 谐振实现逐 tick 一致', () => {
    const definition = sample('builtin.fn.qpr')
    const simulation = compile(
      projectWith(
        [
          generator('src', 1, 50),
          block('zero', 'constant', { value: 0 }),
          block('fn', 'userFunction', functionDefaultParams(definition)),
        ],
        [connection('c1', ['src', 'y'], ['fn', 'r']), connection('c2', ['zero', 'v'], ['fn', 'y'])],
      ),
    )
    const reference = new ResonantController(
      { kp: 1, kr: 100, f0: 50, wc: 5, outMin: -10, outMax: 10 },
      'qpr',
      TICK_RATE,
      1,
    )
    const source = simulation.blocks.find((entry) => entry.id === 'src')
    if (!source) {
      throw new Error('缺少信号源')
    }
    for (let tick = 0; tick < 2000; tick += 1) {
      simulation.advance(1)
      const expected = reference.step(source.outputValues[0], 0)
      expect(outputOf(simulation, 'fn')).toBeCloseTo(expected, 9)
    }
  })

  it('正弦分析器测量 50 Hz / 幅值 10 V 正弦并输出周期脉冲', () => {
    const definition = sample('builtin.fn.sin-analyzer')
    const simulation = compile(
      projectWith(
        [generator('src', 10, 50), block('fn', 'userFunction', functionDefaultParams(definition))],
        [connection('c1', ['src', 'y'], ['fn', 'u'])],
      ),
    )
    simulation.advance(TICK_RATE * 2)
    expect(outputOf(simulation, 'fn', 0)).toBeCloseTo(10 / Math.SQRT2, 2)
    expect(outputOf(simulation, 'fn', 1)).toBeCloseTo(50, 2)
    expect(outputOf(simulation, 'fn', 2)).toBeCloseTo(10, 2)
    expect(outputOf(simulation, 'fn', 3)).toBeGreaterThanOrEqual(0)
    expect(outputOf(simulation, 'fn', 3)).toBeLessThan(2 * Math.PI)
    expect(outputOf(simulation, 'fn', 4)).toBeCloseTo(10 / Math.SQRT2, 2)
    expect(Math.abs(outputOf(simulation, 'fn', 5))).toBeLessThan(1e-3)
    expect(outputOf(simulation, 'fn', 7)).toBe(1)

    let pulses = 0
    for (let tick = 0; tick < TICK_RATE / 5; tick += 1) {
      simulation.advance(1)
      if (outputOf(simulation, 'fn', 6) === 1) {
        pulses += 1
      }
    }
    expect(pulses).toBeGreaterThanOrEqual(9)
    expect(pulses).toBeLessThanOrEqual(11)
  })
})
