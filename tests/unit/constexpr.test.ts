import { describe, expect, it } from 'vitest'
import { compileProject } from '../../src/engine/compile'
import { checkConstexprMark } from '../../src/engine/constexpr'
import type { Simulation } from '../../src/engine/simulation'
import { functionDefaultParams } from '../../src/functions/definitions'
import type { FunctionDefinition } from '../../src/functions/types'
import { validateProject } from '../../src/schema/validate'
import type {
  BlockInstance,
  ComponentDefinition,
  Connection,
  Project,
} from '../../src/schema/project'

function block(
  id: string,
  type: string,
  params: Record<string, unknown> = {},
  constexpr = false,
): BlockInstance {
  return {
    id,
    type,
    name: id,
    position: { x: 0, y: 0 },
    params,
    ...(constexpr ? { constexpr: true } : {}),
  }
}

function connection(id: string, from: [string, string], to: [string, string]): Connection {
  return {
    id,
    from: { blockId: from[0], port: from[1] },
    to: { blockId: to[0], port: to[1] },
  }
}

function projectWith(
  blocks: BlockInstance[],
  connections: Connection[],
  components: ComponentDefinition[] = [],
): Project {
  return {
    version: 1,
    meta: { name: 'constexpr-test', createdAt: '', updatedAt: '' },
    global: { tickRate: 20000, mode: 'max' },
    blocks,
    connections,
    components,
  }
}

function compile(project: Project): Simulation {
  const { simulation, issues } = compileProject(project)
  if (!simulation) {
    throw new Error(issues.map((issue) => issue.message).join('; '))
  }
  return simulation
}

function runtime(simulation: Simulation, id: string) {
  const target = simulation.blocks.find((entry) => entry.id === id)
  if (!target) {
    throw new Error(`缺少块 ${id}`)
  }
  return target
}

function counterFunction(): FunctionDefinition {
  return {
    id: 'fn-counter',
    name: '计数器',
    description: '',
    inputs: [{ id: 'u', label: 'u' }],
    outputs: [{ id: 'y', label: 'y' }],
    params: [],
    implementation: `module.exports = {
  update(ctx) {
    ctx.state.calls = (ctx.state.calls ?? 0) + 1
    return { y: ctx.state.calls * 10 + ctx.inputs.u }
  },
}`,
    bindings: { update: 'update' },
  }
}

function countingComponent(): ComponentDefinition {
  return {
    id: 'counted',
    name: '计数组件',
    description: '',
    inputs: [{ id: 'in1', label: '输入' }],
    outputs: [{ id: 'out1', label: '输出' }],
    params: [],
    blocks: [
      block('in', 'componentInput', { portId: 'in1' }),
      block('fn', 'userFunction', functionDefaultParams(counterFunction()), true),
      block('out', 'componentOutput', { portId: 'out1' }),
    ],
    connections: [
      connection('c1', ['in', 'y'], ['fn', 'u']),
      connection('c2', ['fn', 'y'], ['out', 'u']),
    ],
  }
}

describe('constexpr 常量表达式', () => {
  it('常数输入的标记块只在启动时求值，参数变化后重新折叠', () => {
    const project = projectWith(
      [block('src', 'constant', { value: 3 }), block('g', 'gain', { k: 2 }, true)],
      [connection('c1', ['src', 'v'], ['g', 'u'])],
    )
    const simulation = compile(project)
    // 常量源即使没有显式标记，也固定折叠为 constexpr。
    expect(runtime(simulation, 'src').constexpr).toBe(true)
    expect(runtime(simulation, 'g').constexpr).toBe(true)
    expect(runtime(simulation, 'g').outputValues[0]).toBe(6)

    simulation.advance(5)
    expect(runtime(simulation, 'g').outputValues[0]).toBe(6)

    simulation.updateParams('src', { value: 5 })
    simulation.advance(1)
    expect(runtime(simulation, 'g').outputValues[0]).toBe(10)
  })

  it('未标记的块仍然每个 tick 重算', () => {
    const project = projectWith(
      [block('src', 'constant', { value: 3 }), block('g', 'gain', { k: 2 })],
      [connection('c1', ['src', 'v'], ['g', 'u'])],
    )
    const simulation = compile(project)
    expect(runtime(simulation, 'g').constexpr).toBe(false)
    simulation.advance(1)
    expect(runtime(simulation, 'g').outputValues[0]).toBe(6)
    simulation.updateParams('src', { value: 5 })
    simulation.advance(1)
    expect(runtime(simulation, 'g').outputValues[0]).toBe(10)
  })

  it('动态输入使标记失效，并产生警告而不是错误', () => {
    const project = projectWith(
      [block('v', 'variable', { initial: 2 }), block('g', 'gain', { k: 3 }, true)],
      [connection('c1', ['v', 'v'], ['g', 'u'])],
    )
    const check = checkConstexprMark('g', project.blocks, project.connections, [])
    expect(check.ok).toBe(false)
    expect(check.reason).toContain('u')

    const issues = validateProject(project)
    expect(issues.some((issue) => issue.severity === 'warning')).toBe(true)
    expect(issues.some((issue) => issue.severity === 'error')).toBe(false)

    const simulation = compile(project)
    expect(runtime(simulation, 'g').constexpr).toBe(false)
    simulation.advance(1)
    expect(runtime(simulation, 'g').outputValues[0]).toBe(6)
  })

  it('函数标记 constexpr 后只调用一次 Update', () => {
    const project = projectWith(
      [
        block('src', 'constant', { value: 1 }),
        block('fn', 'userFunction', functionDefaultParams(counterFunction()), true),
      ],
      [connection('c1', ['src', 'v'], ['fn', 'u'])],
    )
    const simulation = compile(project)
    expect(runtime(simulation, 'fn').constexpr).toBe(true)
    expect(runtime(simulation, 'fn').outputValues[0]).toBe(11)

    simulation.advance(5)
    expect(runtime(simulation, 'fn').outputValues[0]).toBe(11)
  })

  it('组件实例标记后，内部接口、标记块与参数源一并折叠', () => {
    const component = countingComponent()
    const project = projectWith(
      [
        block('src', 'constant', { value: 1 }),
        block('inst', 'component', { componentId: component.id }, true),
      ],
      [connection('c1', ['src', 'v'], ['inst', 'in1'])],
      [component],
    )
    expect(
      checkConstexprMark('inst', project.blocks, project.connections, project.components),
    ).toEqual({ ok: true })

    const simulation = compile(project)
    expect(runtime(simulation, 'inst::in').constexpr).toBe(true)
    expect(runtime(simulation, 'inst::fn').constexpr).toBe(true)
    expect(runtime(simulation, 'inst::out').constexpr).toBe(true)
    expect(runtime(simulation, 'inst::out').outputValues[0]).toBe(11)

    simulation.advance(5)
    expect(runtime(simulation, 'inst::out').outputValues[0]).toBe(11)

    simulation.updateParams('src', { value: 3 })
    simulation.advance(1)
    // 上游常数变化只触发一次重新折叠，函数 Update 的调用计数从 1 变为 2。
    expect(runtime(simulation, 'inst::out').outputValues[0]).toBe(23)
  })

  it('组件内部未全部标记时不允许标记，并给出警告', () => {
    const component = countingComponent()
    component.blocks = component.blocks.map((entry) =>
      entry.id === 'fn' ? { ...entry, constexpr: undefined } : entry,
    )
    const project = projectWith(
      [
        block('src', 'constant', { value: 1 }),
        block('inst', 'component', { componentId: component.id }, true),
      ],
      [connection('c1', ['src', 'v'], ['inst', 'in1'])],
      [component],
    )
    const check = checkConstexprMark(
      'inst',
      project.blocks,
      project.connections,
      project.components,
    )
    expect(check.ok).toBe(false)
    expect(check.reason).toContain('内部')

    const issues = validateProject(project)
    expect(issues.some((issue) => issue.severity === 'warning')).toBe(true)

    const simulation = compile(project)
    expect(runtime(simulation, 'inst::fn').constexpr).toBe(false)
    simulation.advance(3)
    expect(runtime(simulation, 'inst::fn').outputValues[0]).toBe(31)
  })

  it('被触发输入门控的组件不能标记为 constexpr', () => {
    const component = countingComponent()
    const project = projectWith(
      [
        block('src', 'constant', { value: 1 }),
        block('gate-trig', 'triggerOut', { mode: 'level' }),
        block('inst', 'component', { componentId: component.id }, true),
      ],
      [
        connection('c1', ['src', 'v'], ['inst', 'in1']),
        connection('c0', ['src', 'v'], ['gate-trig', 'u']),
        connection('c2', ['gate-trig', 'trig'], ['inst', '__trigger']),
      ],
      [component],
    )
    const check = checkConstexprMark(
      'inst',
      project.blocks,
      project.connections,
      project.components,
    )
    expect(check.ok).toBe(false)
    expect(check.reason).toContain('触发')
  })
})
