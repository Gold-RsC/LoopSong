import { describe, expect, it } from 'vitest'
import { compileProject } from '../../src/engine/compile'
import { collectIncrementalUpdates } from '../../src/engine/paramSync'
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
  inputValues?: Record<string, number>,
): BlockInstance {
  return {
    id,
    type,
    name: id,
    position: { x: 0, y: 0 },
    params,
    ...(inputValues ? { inputValues } : {}),
  }
}

function connection(id: string, from: [string, string], to: [string, string]): Connection {
  return { id, from: { blockId: from[0], port: from[1] }, to: { blockId: to[0], port: to[1] } }
}

function ampComponent(): ComponentDefinition {
  return {
    id: 'comp.amp',
    name: '放大',
    description: '',
    inputs: [{ id: 'in1', label: '输入' }],
    outputs: [{ id: 'out1', label: '输出' }],
    params: [],
    blocks: [
      block('in', 'componentInput', { portId: 'in1' }),
      block('gain', 'gain', { k: 2 }),
      block('out', 'componentOutput', { portId: 'out1' }),
    ],
    connections: [
      connection('c1', ['in', 'y'], ['gain', 'u']),
      connection('c2', ['gain', 'y'], ['out', 'u']),
    ],
  }
}

function baseProject(): Project {
  return {
    version: 1,
    meta: { name: 'param-sync', createdAt: '', updatedAt: '' },
    global: { tickRate: 20000, mode: 'max' },
    blocks: [
      block('src', 'constant', { value: 3 }),
      block('inst', 'component', { componentId: 'comp.amp' }),
      block('zero', 'constant', { value: 0 }),
      block('target', 'constant', { value: 2 }),
      block('p', 'functionCall', {
        moduleId: 'builtin.module.p',
        method: 'update',
        instanceId: 'default',
      }),
    ],
    connections: [
      connection('c1', ['src', 'v'], ['inst', 'in1']),
      connection('c2', ['zero', 'v'], ['p', 'now']),
      connection('c3', ['target', 'v'], ['p', 'target']),
    ],
    components: [ampComponent()],
    functionModules: [],
    functionInstances: [
      {
        id: 'default',
        moduleId: 'builtin.module.p',
        initArgs: { kp: 1, out_min: -100, out_max: 100 },
      },
    ],
  }
}

describe('工程参数增量同步', () => {
  it('顶层普通块 / 组件实例参数只生成对应块更新', () => {
    const previous = baseProject()
    const next = structuredClone(previous)
    const src = next.blocks.find((entry) => entry.id === 'src')!
    src.params.value = 5
    const inst = next.blocks.find((entry) => entry.id === 'inst')!
    inst.params.scale = 4
    const updates = collectIncrementalUpdates(previous, next)
    expect(updates.blockParams.map((entry) => entry.blockId).sort()).toEqual(['inst', 'src'])
    expect(updates.blockInputValues).toEqual([])
    expect(updates.functionInstances).toEqual([])
  })

  it('组件定义内部块参数变化映射为展开后的运行时块更新，不触发重编译', () => {
    const previous = baseProject()
    const next = structuredClone(previous)
    next.components[0]!.blocks.find((entry) => entry.id === 'gain')!.params.k = 5
    const updates = collectIncrementalUpdates(previous, next)
    expect(updates.blockParams).toEqual([{ blockId: 'inst::gain', params: { k: 5 } }])
    expect(updates.blockInputValues).toEqual([])

    // 仅修改组件名称 / 内部位置不应产生任何同步更新
    const cosmetic = structuredClone(previous)
    cosmetic.components[0]!.name = '改名'
    cosmetic.components[0]!.blocks[1]!.position = { x: 200, y: 80 }
    expect(collectIncrementalUpdates(previous, cosmetic)).toEqual({
      blockParams: [],
      blockInputValues: [],
      functionInstances: [],
    })
  })

  it('函数对象实例 init 参数变化生成实例更新；新增 / 删除配置也能识别', () => {
    const previous = baseProject()
    const next = structuredClone(previous)
    next.functionInstances![0]!.initArgs.kp = 3
    expect(collectIncrementalUpdates(previous, next).functionInstances).toEqual([
      {
        moduleId: 'builtin.module.p',
        instanceId: 'default',
        initArgs: { kp: 3, out_min: -100, out_max: 100 },
      },
    ])

    const removed = structuredClone(previous)
    removed.functionInstances = []
    expect(collectIncrementalUpdates(previous, removed).functionInstances).toEqual([
      { moduleId: 'builtin.module.p', instanceId: 'default', initArgs: null },
    ])

    const added = structuredClone(previous)
    added.functionInstances!.push({
      id: 'second',
      moduleId: 'builtin.module.p',
      initArgs: { kp: 2, out_min: -10, out_max: 10 },
    })
    expect(collectIncrementalUpdates(previous, added).functionInstances).toEqual([
      {
        moduleId: 'builtin.module.p',
        instanceId: 'second',
        initArgs: { kp: 2, out_min: -10, out_max: 10 },
      },
    ])
  })

  it('增量更新组件内部块与函数 init 参数时 tick 保持连续且新参数在下一次执行生效', () => {
    const previous = baseProject()
    const next = structuredClone(previous)
    next.components[0]!.blocks.find((entry) => entry.id === 'gain')!.params.k = 5
    next.functionInstances![0]!.initArgs.kp = 3
    const { simulation, issues } = compileProject(previous)
    expect(issues.filter((issue) => issue.severity === 'error')).toEqual([])
    expect(simulation).not.toBeNull()
    simulation!.advance(3)
    expect(simulation!.tick).toBe(3)
    expect(simulation!.getOutputValue('inst::gain', 'y')).toBeCloseTo(6, 9)
    expect(simulation!.getOutputValue('p', 'out')).toBeCloseTo(2, 9)

    const updates = collectIncrementalUpdates(previous, next)
    for (const update of updates.blockParams) {
      simulation!.updateParams(update.blockId, update.params)
    }
    for (const update of updates.functionInstances) {
      simulation!.updateFunctionInstanceInitArgs(
        update.moduleId,
        update.instanceId,
        update.initArgs,
      )
    }
    // 尚未推进 tick：仿真时间不被重置，新参数等待下一次执行
    expect(simulation!.tick).toBe(3)
    expect(simulation!.getOutputValue('inst::gain', 'y')).toBeCloseTo(6, 9)
    expect(simulation!.getOutputValue('p', 'out')).toBeCloseTo(2, 9)

    simulation!.advance(1)
    expect(simulation!.tick).toBe(4)
    expect(simulation!.getOutputValue('inst::gain', 'y')).toBeCloseTo(15, 9)
    expect(simulation!.getOutputValue('p', 'out')).toBeCloseTo(6, 9)
  })
})
