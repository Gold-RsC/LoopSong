import { describe, expect, it } from 'vitest'
import { compileProject } from '../../src/engine/compile'
import type { Simulation } from '../../src/engine/simulation'
import {
  functionDefaultParams,
  functionToBlockDefinition,
  getFunctionDefinitionFromBlock,
} from '../../src/functions/definitions'
import type { FunctionDefinition } from '../../src/functions/types'
import type { BlockInstance, ComponentParam, Connection, Project } from '../../src/schema/project'

function makeFunction(overrides: Partial<FunctionDefinition> = {}): FunctionDefinition {
  return {
    id: 'fn-test',
    name: '测试函数',
    description: '',
    inputs: [{ id: 'u', label: 'u' }],
    outputs: [{ id: 'y', label: 'y' }],
    params: [{ id: 'k', label: 'K', kind: 'number', defaultValue: 2 }],
    implementation:
      'module.exports = { update(ctx) { return { y: ctx.inputs.u * ctx.params.k } } }',
    bindings: { update: 'update' },
    ...overrides,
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
  return {
    id,
    from: { blockId: from[0], port: from[1] },
    to: { blockId: to[0], port: to[1] },
  }
}

function projectWith(blocks: BlockInstance[], connections: Connection[]): Project {
  return {
    version: 1,
    meta: { name: 'function-test', createdAt: '', updatedAt: '' },
    global: { tickRate: 20000, mode: 'max' },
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

function outputOf(simulation: Simulation, id: string): number {
  const target = simulation.blocks.find((entry) => entry.id === id)
  if (!target) {
    throw new Error(`缺少块 ${id}`)
  }
  return target.outputValues[0]
}

describe('用户函数元件', () => {
  it('执行绑定的 JS Update 并接收输入与参数', () => {
    const definition = makeFunction()
    const project = projectWith(
      [
        block('src', 'constant', { value: 3 }),
        block('fn', 'userFunction', functionDefaultParams(definition)),
      ],
      [connection('c1', ['src', 'v'], ['fn', 'u'])],
    )
    const simulation = compile(project)
    simulation.advance(1)
    expect(outputOf(simulation, 'fn')).toBe(6)
  })

  it('调用 Init、Reset 和 Trigger，Trigger 为假时跳过 Update', () => {
    const definition = makeFunction({
      inputs: [
        { id: 'u', label: 'u' },
        { id: 'gate', label: 'gate' },
      ],
      implementation: `function MyInit(ctx) {
  ctx.state.initCount = (ctx.state.initCount ?? 0) + 1
}
function MyReset(ctx) {
  ctx.state.n = 99
}
function MyTrigger(ctx) {
  return ctx.inputs.gate > 0
}
function MyUpdate(ctx) {
  ctx.state.n = (ctx.state.n ?? 0) + 1
  return { y: ctx.state.n + ctx.state.initCount }
}
module.exports = { MyInit, MyReset, MyTrigger, MyUpdate }`,
      bindings: {
        init: 'MyInit',
        reset: 'MyReset',
        trigger: 'MyTrigger',
        update: 'MyUpdate',
      },
    })
    const project = projectWith(
      [
        block('u', 'constant', { value: 2 }),
        block('gate', 'constant', { value: 0 }),
        block('fn', 'userFunction', functionDefaultParams(definition)),
      ],
      [connection('cu', ['u', 'v'], ['fn', 'u']), connection('cg', ['gate', 'v'], ['fn', 'gate'])],
    )
    const simulation = compile(project)
    simulation.advance(1)
    expect(outputOf(simulation, 'fn')).toBe(0)

    simulation.updateParams('gate', { value: 1 })
    simulation.advance(1)
    expect(outputOf(simulation, 'fn')).toBe(101)

    simulation.advance(1)
    expect(outputOf(simulation, 'fn')).toBe(102)

    simulation.reset()
    expect(outputOf(simulation, 'fn')).toBe(0)
    simulation.advance(1)
    expect(outputOf(simulation, 'fn')).toBe(101)
  })

  it('把函数定义映射为连续块接口和参数字段', () => {
    const definition = makeFunction()
    const blockDefinition = functionToBlockDefinition(definition)
    expect(blockDefinition.category).toBe('function')
    expect(blockDefinition.continuous).toBe(true)
    expect(blockDefinition.isFunction).toBe(true)
    expect(blockDefinition.hideTrigger).toBe(true)
    expect(blockDefinition.inputs.map((port) => port.id)).toEqual(['u'])
    expect(blockDefinition.outputs.map((port) => port.id)).toEqual(['y'])
    expect(blockDefinition.fields.map((field) => field.key)).toEqual(['k'])
    expect(blockDefinition.nodeFields).toEqual(['k'])
    expect(blockDefinition.defaultParams.k).toBe(2)
    expect(blockDefinition.defaultParams.functionDefinition).toEqual(definition)
  })

  it('从元件参数中解析嵌入的函数定义', () => {
    const definition = makeFunction()
    const params = functionDefaultParams(definition)
    expect(getFunctionDefinitionFromBlock(block('fn', 'userFunction', params))).toEqual(definition)
    expect(getFunctionDefinitionFromBlock(block('fn', 'userFunction', {}))).toBeUndefined()
  })

  it('接口 id 重复时拒绝编译', () => {
    const definition = makeFunction({
      outputs: [{ id: 'u', label: '重复' }],
    })
    const project = projectWith(
      [block('fn', 'userFunction', functionDefaultParams(definition))],
      [],
    )
    const { simulation, issues } = compileProject(project)
    expect(simulation).toBeNull()
    expect(issues.some((issue) => issue.message.includes('接口 id 重复'))).toBe(true)
  })

  it('参数 id 使用保留名时拒绝编译', () => {
    const definition = makeFunction({
      params: [
        {
          id: 'functionDefinition',
          label: '非法',
          kind: 'number',
          defaultValue: 0,
        } satisfies ComponentParam,
      ],
    })
    const project = projectWith(
      [block('fn', 'userFunction', functionDefaultParams(definition))],
      [],
    )
    const { simulation, issues } = compileProject(project)
    expect(simulation).toBeNull()
    expect(issues.some((issue) => issue.message.includes('参数 id 重复或保留'))).toBe(true)
  })

  it('JS 实现缺少绑定函数时给出编译错误', () => {
    const definition = makeFunction({
      implementation: 'module.exports = {}',
    })
    const project = projectWith(
      [
        block('src', 'constant', { value: 1 }),
        block('fn', 'userFunction', functionDefaultParams(definition)),
      ],
      [connection('c1', ['src', 'v'], ['fn', 'u'])],
    )
    const { issues } = compileProject(project)
    expect(issues.some((issue) => issue.message.includes('找不到绑定函数 update'))).toBe(true)
  })

  it('运行时异常包含函数名、生命周期阶段与 tick', () => {
    const definition = makeFunction({
      implementation: 'module.exports = { update() { throw new Error("boom") } }',
    })
    const project = projectWith(
      [
        block('src', 'constant', { value: 1 }),
        block('fn', 'userFunction', functionDefaultParams(definition)),
      ],
      [connection('c1', ['src', 'v'], ['fn', 'u'])],
    )
    const simulation = compile(project)
    expect(() => simulation.advance(1)).toThrow(/函数「测试函数」Update 执行失败（tick 0）：boom/)
  })
})
