import { describe, expect, it } from 'vitest'
import { compileProject } from '../../src/engine/compile'
import type { Simulation } from '../../src/engine/simulation'
import {
  collectComponentDependencies,
  getDefinitionForBlock,
} from '../../src/components/definitions'
import { builtinComponents } from '../../src/components/presets'
import type {
  BlockInstance,
  ComponentDefinition,
  Connection,
  Project,
} from '../../src/schema/project'

const TICK_RATE = 20000
const DT = 1 / TICK_RATE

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

function projectWith(
  blocks: BlockInstance[],
  connections: Connection[],
  components: ComponentDefinition[] = [],
): Project {
  return {
    version: 1,
    meta: { name: 'trigger-test', createdAt: '', updatedAt: '' },
    global: { tickRate: TICK_RATE, mode: 'max' },
    blocks,
    connections,
    components,
  }
}

function compile(
  blocks: BlockInstance[],
  connections: Connection[],
  components: ComponentDefinition[] = [],
): Simulation {
  const { simulation, issues } = compileProject(projectWith(blocks, connections, components))
  if (!simulation) {
    throw new Error(issues.map((issue) => issue.message).join('; '))
  }
  return simulation
}

function outputOf(simulation: Simulation, id: string): number {
  const target = simulation.blocks.find((entry) => entry.id === id)
  if (!target) {
    throw new Error(`缺少块 ${id}`)
  }
  return target.outputValues[0]
}

function componentOutputOf(simulation: Simulation, prefix: string, portId: string): number {
  const target = simulation.blocks.find(
    (entry) =>
      entry.id.startsWith(prefix) &&
      entry.type === 'componentOutput' &&
      entry.params.portId === portId,
  )
  if (!target) {
    throw new Error(`缺少组件输出 ${prefix} ${portId}`)
  }
  return target.outputValues[0]
}

function integratorComponent(): ComponentDefinition {
  return {
    id: 'gated-integrator',
    name: '触发积分器',
    description: '',
    inputs: [{ id: 'in1', label: 'u' }],
    outputs: [{ id: 'out1', label: 'y' }],
    params: [],
    blocks: [
      block('in', 'componentInput', { portId: 'in1' }),
      block('int', 'integrator', { initial: 0 }),
      block('out', 'componentOutput', { portId: 'out1' }),
    ],
    connections: [
      connection('c1', ['in', 'y'], ['int', 'u']),
      connection('c2', ['int', 'y'], ['out', 'u']),
    ],
  }
}

describe('触发输出', () => {
  const cases = [
    { mode: 'rising', afterRise: 1, afterHold: 0, afterFall: 0 },
    { mode: 'falling', afterRise: 0, afterHold: 0, afterFall: 1 },
    { mode: 'level', afterRise: 1, afterHold: 1, afterFall: 0 },
  ]

  for (const entry of cases) {
    it(`${entry.mode} 模式输出正确`, () => {
      const simulation = compile(
        [block('src', 'constant', { value: 0 }), block('trig', 'triggerOut', { mode: entry.mode })],
        [connection('c1', ['src', 'v'], ['trig', 'u'])],
      )

      simulation.advance(1)
      expect(outputOf(simulation, 'trig')).toBe(0)

      simulation.updateParams('src', { value: 1 })
      simulation.advance(1)
      expect(outputOf(simulation, 'trig')).toBe(entry.afterRise)

      simulation.advance(1)
      expect(outputOf(simulation, 'trig')).toBe(entry.afterHold)

      simulation.updateParams('src', { value: 0 })
      simulation.advance(1)
      expect(outputOf(simulation, 'trig')).toBe(entry.afterFall)
    })
  }

  it('上电即为高电平时按一次上升沿处理', () => {
    const simulation = compile(
      [block('src', 'constant', { value: 1 }), block('trig', 'triggerOut', { mode: 'rising' })],
      [connection('c1', ['src', 'v'], ['trig', 'u'])],
    )
    simulation.advance(1)
    expect(outputOf(simulation, 'trig')).toBe(1)
    simulation.advance(1)
    expect(outputOf(simulation, 'trig')).toBe(0)
  })
})

describe('组件触发输入', () => {
  it('电平触发期间执行，其余时间冻结内部状态和输出', () => {
    const component = integratorComponent()
    const simulation = compile(
      [
        block('u', 'constant', { value: 1 }),
        block('gate', 'constant', { value: 0 }),
        block('gate-trig', 'triggerOut', { mode: 'level' }),
        block('inst', 'component', { componentId: component.id }),
      ],
      [
        connection('c1', ['u', 'v'], ['inst', 'in1']),
        connection('c0', ['gate', 'v'], ['gate-trig', 'u']),
        connection('c2', ['gate-trig', 'trig'], ['inst', '__trigger']),
      ],
      [component],
    )

    simulation.advance(5)
    expect(outputOf(simulation, 'inst::out')).toBe(0)

    simulation.updateParams('gate', { value: 1 })
    simulation.advance(3)
    expect(outputOf(simulation, 'inst::out')).toBeCloseTo(3 * DT)

    simulation.updateParams('gate', { value: 0 })
    simulation.advance(3)
    expect(outputOf(simulation, 'inst::out')).toBeCloseTo(3 * DT)

    simulation.updateParams('gate', { value: 1 })
    simulation.advance(2)
    expect(outputOf(simulation, 'inst::out')).toBeCloseTo(5 * DT)
  })

  it('上升沿触发输出只让组件执行一个 tick', () => {
    const component = integratorComponent()
    const simulation = compile(
      [
        block('u', 'constant', { value: 1 }),
        block('gate', 'constant', { value: 0 }),
        block('trig', 'triggerOut', { mode: 'rising' }),
        block('inst', 'component', { componentId: component.id }),
      ],
      [
        connection('c1', ['u', 'v'], ['inst', 'in1']),
        connection('c2', ['gate', 'v'], ['trig', 'u']),
        connection('c3', ['trig', 'trig'], ['inst', '__trigger']),
      ],
      [component],
    )

    simulation.advance(5)
    expect(outputOf(simulation, 'inst::out')).toBe(0)

    simulation.updateParams('gate', { value: 1 })
    simulation.advance(1)
    expect(outputOf(simulation, 'inst::out')).toBeCloseTo(DT)

    simulation.advance(3)
    expect(outputOf(simulation, 'inst::out')).toBeCloseTo(DT)

    simulation.updateParams('gate', { value: 0 })
    simulation.advance(3)
    simulation.updateParams('gate', { value: 1 })
    simulation.advance(1)
    expect(outputOf(simulation, 'inst::out')).toBeCloseTo(2 * DT)
  })

  it('data_ready 直接触发 PI 组件，每个工频周期只更新一次', () => {
    const analyzer = builtinComponents.find(
      (component) => component.id === 'builtin.diansai-sin-analyzer',
    )
    const pi = builtinComponents.find((component) => component.id === 'builtin.diansai-pi')
    if (!analyzer || !pi) {
      throw new Error('缺少正弦分析器或 PI 组件')
    }
    const dependencies = new Map<string, ComponentDefinition>()
    for (const component of [analyzer, pi]) {
      for (const entry of collectComponentDependencies(component, builtinComponents)) {
        dependencies.set(entry.id, entry)
      }
    }

    const simulation = compile(
      [
        block('src', 'function', {
          waveform: 'sine',
          amplitude: 1,
          frequency: 50,
          phase: 0,
          offset: 0,
        }),
        block('r', 'constant', { value: 24 }),
        block('analyzer', 'component', { componentId: analyzer.id }),
        block('pi', 'component', {
          componentId: pi.id,
          kp: 0.01,
          ki: 0.005,
          out_min: 0,
          out_max: 6,
          initial_output: 2.8,
        }),
      ],
      [
        connection('c1', ['src', 'y'], ['analyzer', 'in1']),
        connection('c2', ['analyzer', 'out1'], ['pi', 'y']),
        connection('c3', ['r', 'v'], ['pi', 'r']),
        connection('c4', ['analyzer', 'out8'], ['pi', '__trigger']),
      ],
      Array.from(dependencies.values()),
    )

    let state = 2.8
    let latestOutput = 0
    let previousError = 0
    let updateCount = 0
    for (let tick = 0; tick < 8000; tick += 1) {
      simulation.advance(1)
      if (componentOutputOf(simulation, 'analyzer::', 'out8') >= 0.5) {
        const error = 24 - componentOutputOf(simulation, 'analyzer::', 'out1')
        state = Math.min(6, Math.max(0, state + 0.01 * (error - previousError) + 0.005 * error))
        previousError = error
        latestOutput = state
        updateCount += 1
      }
      expect(componentOutputOf(simulation, 'pi::', 'out')).toBeCloseTo(latestOutput, 9)
    }
    expect(updateCount).toBeGreaterThanOrEqual(3)
  })

  it('外层组件触发会门控嵌套组件的内部块', () => {
    const inner = integratorComponent()
    const outer: ComponentDefinition = {
      id: 'outer',
      name: '外层',
      description: '',
      inputs: [{ id: 'in1', label: 'u' }],
      outputs: [{ id: 'out1', label: 'y' }],
      params: [],
      blocks: [
        block('in', 'componentInput', { portId: 'in1' }),
        block('inner', 'component', { componentId: inner.id }),
        block('out', 'componentOutput', { portId: 'out1' }),
      ],
      connections: [
        connection('c1', ['in', 'y'], ['inner', 'in1']),
        connection('c2', ['inner', 'out1'], ['out', 'u']),
      ],
    }
    const simulation = compile(
      [
        block('u', 'constant', { value: 1 }),
        block('gate', 'constant', { value: 0 }),
        block('gate-trig', 'triggerOut', { mode: 'level' }),
        block('inst', 'component', { componentId: outer.id }),
      ],
      [
        connection('c1', ['u', 'v'], ['inst', 'in1']),
        connection('c0', ['gate', 'v'], ['gate-trig', 'u']),
        connection('c2', ['gate-trig', 'trig'], ['inst', '__trigger']),
      ],
      [outer, inner],
    )

    simulation.advance(5)
    expect(outputOf(simulation, 'inst::inner::out')).toBe(0)

    simulation.updateParams('gate', { value: 1 })
    simulation.advance(2)
    expect(outputOf(simulation, 'inst::inner::out')).toBeCloseTo(2 * DT)
  })
})

describe('触发源类型', () => {
  it('所有内置组件实例都提供可选触发输入', () => {
    for (const component of builtinComponents) {
      const definition = getDefinitionForBlock(
        block('inst', 'component', { componentId: component.id }),
        builtinComponents,
      )
      expect(definition?.inputs.find((port) => port.id === '__trigger')).toMatchObject({
        optional: true,
      })
    }
  })

  it('data_ready 可接入组件触发输入，组件实例提供 __trigger 端口', () => {
    const analyzer = builtinComponents.find(
      (component) => component.id === 'builtin.diansai-sin-analyzer',
    )
    if (!analyzer) {
      throw new Error('缺少正弦分析器')
    }
    const definition = getDefinitionForBlock(
      block('inst', 'component', { componentId: analyzer.id }),
      [analyzer],
    )
    const triggerPort = definition?.inputs.find((port) => port.id === '__trigger')
    expect(triggerPort).toMatchObject({ optional: true })
    expect(definition?.outputs.find((port) => port.id === 'out8')?.kind).toBe('trigger')
  })
})

describe('触发源元件与电平触发语义', () => {
  it('周期触发按 period / offset 输出单 tick 脉冲并受使能门控', () => {
    const simulation = compile(
      [
        block('clk', 'triggerClock', { period: 4, offset: 1 }),
        block('enable', 'constant', { value: 1 }),
      ],
      [connection('c1', ['enable', 'v'], ['clk', 'enable'])],
    )
    const outputs: number[] = []
    for (let tick = 0; tick < 10; tick += 1) {
      simulation.advance(1)
      outputs.push(outputOf(simulation, 'clk'))
    }
    expect(outputs).toEqual([0, 1, 0, 0, 0, 1, 0, 0, 0, 1])

    simulation.updateParams('enable', { value: 0 })
    simulation.advance(4)
    expect(outputOf(simulation, 'clk')).toBe(0)
  })

  it('周期触发未接使能时默认开启', () => {
    const simulation = compile([block('clk', 'triggerClock', { period: 2, offset: 0 })], [])
    const outputs: number[] = []
    for (let tick = 0; tick < 5; tick += 1) {
      simulation.advance(1)
      outputs.push(outputOf(simulation, 'clk'))
    }
    expect(outputs).toEqual([1, 0, 1, 0, 1])
  })

  it('启动触发只在复位后的首个 tick 输出一次', () => {
    const simulation = compile([block('start', 'triggerStart')], [])
    simulation.advance(1)
    expect(outputOf(simulation, 'start')).toBe(1)
    simulation.advance(3)
    expect(outputOf(simulation, 'start')).toBe(0)
    simulation.reset()
    simulation.advance(1)
    expect(outputOf(simulation, 'start')).toBe(1)
    simulation.advance(1)
    expect(outputOf(simulation, 'start')).toBe(0)
  })

  it('边沿 / 电平触发支持变化沿模式', () => {
    const simulation = compile(
      [block('src', 'constant', { value: 0 }), block('trig', 'triggerOut', { mode: 'change' })],
      [connection('c1', ['src', 'v'], ['trig', 'u'])],
    )
    simulation.advance(1)
    expect(outputOf(simulation, 'trig')).toBe(0)
    simulation.updateParams('src', { value: 0.8 })
    simulation.advance(1)
    expect(outputOf(simulation, 'trig')).toBe(1)
    simulation.advance(1)
    expect(outputOf(simulation, 'trig')).toBe(0)
    simulation.updateParams('src', { value: 0 })
    simulation.advance(1)
    expect(outputOf(simulation, 'trig')).toBe(1)
  })

  it('周期触发通过高电平持续执行触发体，低电平时冻结状态', () => {
    const component = integratorComponent()
    const simulation = compile(
      [
        block('u', 'constant', { value: 1 }),
        block('clk', 'triggerClock', { period: 1, offset: 0 }),
        block('enable', 'constant', { value: 1 }),
        block('inst', 'component', { componentId: component.id }),
      ],
      [
        connection('c1', ['u', 'v'], ['inst', 'in1']),
        connection('c2', ['clk', 'trig'], ['inst', '__trigger']),
        connection('c3', ['enable', 'v'], ['clk', 'enable']),
      ],
      [component],
    )
    simulation.advance(3)
    expect(outputOf(simulation, 'inst::out')).toBeCloseTo(3 * DT)
    simulation.updateParams('enable', { value: 0 })
    simulation.advance(3)
    expect(outputOf(simulation, 'inst::out')).toBeCloseTo(3 * DT)
    simulation.updateParams('enable', { value: 1 })
    simulation.advance(2)
    expect(outputOf(simulation, 'inst::out')).toBeCloseTo(5 * DT)
  })

  it('元件遗留的 trigger 字段被忽略，块按每 tick 执行', () => {
    const legacy = Object.assign(block('int', 'integrator', { initial: 0 }), {
      trigger: { period: 5, offset: 2, priority: 0 },
    })
    const simulation = compile(
      [block('u', 'constant', { value: 1 }), legacy],
      [connection('c1', ['u', 'v'], ['int', 'u'])],
    )
    simulation.advance(1)
    expect(outputOf(simulation, 'int')).toBeCloseTo(DT, 9)
    simulation.advance(1)
    expect(outputOf(simulation, 'int')).toBeCloseTo(2 * DT, 9)
  })
})

describe('所有基础元件均可原位触发', () => {
  it('普通数学元件也提供可选触发输入并按电平冻结输出', () => {
    const definition = getDefinitionForBlock(block('gain', 'gain', { k: 2 }), [], [])
    expect(definition?.inputs.find((port) => port.id === '__trigger')).toMatchObject({
      optional: true,
      kind: 'trigger',
    })
    const simulation = compile(
      [
        block('src', 'constant', { value: 3 }),
        block('gate', 'constant', { value: 0 }),
        block('gate-trig', 'triggerOut', { mode: 'level' }),
        block('gain', 'gain', { k: 2 }),
      ],
      [
        connection('c1', ['src', 'v'], ['gain', 'u']),
        connection('c0', ['gate', 'v'], ['gate-trig', 'u']),
        connection('c2', ['gate-trig', 'trig'], ['gain', '__trigger']),
      ],
    )
    simulation.advance(2)
    expect(outputOf(simulation, 'gain')).toBe(0)
    simulation.updateParams('gate', { value: 1 })
    simulation.advance(1)
    expect(outputOf(simulation, 'gain')).toBe(6)
    simulation.updateParams('gate', { value: 0 })
    simulation.updateParams('src', { value: 5 })
    simulation.advance(2)
    expect(outputOf(simulation, 'gain')).toBe(6)
  })
})
