import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { runSimulationCli } from '../../src/cli/simulate'
import { compileProject } from '../../src/engine/compile'
import { expandProject } from '../../src/engine/expand'
import type { Simulation } from '../../src/engine/simulation'
import {
  auditProjectOrder,
  checkOrderEdgeCandidate,
  type OrderAuditIssue,
} from '../../src/schema/orderPolicy'
import type {
  BlockInstance,
  ComponentDefinition,
  Connection,
  FunctionModuleDefinition,
  OrderEdge,
  Project,
} from '../../src/schema/project'
import { validateProject } from '../../src/schema/validate'
import { useProjectStore } from '../../src/store/projectStore'

const TICK_RATE = 20000

function block(
  id: string,
  type: string,
  params: Record<string, unknown> = {},
  extra: Partial<BlockInstance> = {},
): BlockInstance {
  return {
    id,
    type,
    name: id,
    position: { x: 0, y: 0 },
    params,
    ...extra,
  }
}

function connection(id: string, from: [string, string], to: [string, string]): Connection {
  return { id, from: { blockId: from[0], port: from[1] }, to: { blockId: to[0], port: to[1] } }
}

function orderEdge(id: string, from: string, to: string): OrderEdge {
  return { id, from, to }
}

function projectWith(
  blocks: BlockInstance[],
  connections: Connection[] = [],
  extra: Partial<Project> = {},
): Project {
  return {
    version: 1,
    meta: { name: 'order-test', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' },
    global: { tickRate: TICK_RATE, mode: 'max' },
    blocks,
    connections,
    components: [],
    functionModules: [],
    functionInstances: [],
    ...extra,
  }
}

function compile(project: Project): Simulation {
  const { simulation, issues } = compileProject(project)
  if (!simulation) {
    throw new Error(issues.map((issue) => issue.message).join('; '))
  }
  return simulation
}

function outputOf(simulation: Simulation, id: string, portOrIndex: string | number = 0): number {
  const target = simulation.blocks.find((entry) => entry.id === id)
  if (!target) {
    throw new Error(`缺少块 ${id}`)
  }
  const index =
    typeof portOrIndex === 'number' ? portOrIndex : target.outputPortIds.indexOf(portOrIndex)
  if (index < 0) {
    throw new Error(`块 ${id} 缺少输出 ${String(portOrIndex)}`)
  }
  return target.outputValues[index]
}

function errorsOf(project: Project) {
  return validateProject(project).filter((issue) => issue.severity === 'error')
}

function hasCode(issues: { code?: string }[], code: string): boolean {
  return issues.some((issue) => issue.code === code)
}

const SHARED_MODULE: FunctionModuleDefinition = {
  id: 'test.shared-order',
  name: '共享状态对象',
  description: '',
  libraryId: 'test',
  libraryName: '测试',
  source: `function init() {
  this.count = 0
}

function bump() {
  this.count += 1
  return { y: this.count }
}

function peek() {
  return { y: this.count }
}

function get() {
  return { count: this.count }
}

module.exports = { init, bump, peek, get }`,
  params: [],
  methods: [
    {
      name: 'bump',
      label: 'bump',
      inputs: [],
      outputs: [{ id: 'y', label: 'y', kind: 'number' }],
    },
    {
      name: 'peek',
      label: 'peek',
      inputs: [],
      outputs: [{ id: 'y', label: 'y', kind: 'number' }],
    },
  ],
  getter: {
    name: 'get',
    label: '读取状态',
    fields: [{ id: 'count', label: '计数', kind: 'number' }],
  },
}

describe('顺序连线（order edge）语义', () => {
  it('无因果关系的两个根节点通过顺序连线严格同 tick 先后执行，不创建触发作用域', () => {
    const project = projectWith(
      [
        block('peek', 'functionCall', {
          moduleId: SHARED_MODULE.id,
          method: 'peek',
          instanceId: 'shared',
        }),
        block('bump', 'functionCall', {
          moduleId: SHARED_MODULE.id,
          method: 'bump',
          instanceId: 'shared',
        }),
      ],
      [],
      {
        functionModules: [SHARED_MODULE],
        orderEdges: [orderEdge('ord_1', 'bump', 'peek')],
      },
    )
    expect(errorsOf(project)).toEqual([])
    const extraAudit = auditProjectOrder(project).issues.filter((issue) => issue.severity === 'error')
    expect(extraAudit).toEqual([])
    const simulation = compile(project)
    const bump = simulation.blocks.find((entry) => entry.id === 'bump')
    const peek = simulation.blocks.find((entry) => entry.id === 'peek')
    expect(bump?.outputPortIds).not.toContain('__done')
    expect(peek?.outputPortIds).not.toContain('__done')
    expect(peek?.scopeGates).toEqual([])
    expect(bump?.scopeGates).toEqual([])
    simulation.advance(2)
    // 即使 blocks 数组中 peek 在 bump 之前，顺序连线也保证同一 tick 先 bump 后 peek。
    expect(outputOf(simulation, 'bump')).toBe(2)
    expect(outputOf(simulation, 'peek')).toBe(2)
  })

  it('顺序连线不传播冻结：A 被触发冻结跳过，B 仍按根作用域执行', () => {
    const project = projectWith(
      [
        block('gate', 'constant', { value: 0 }),
        block('gate-trig', 'triggerOut', { mode: 'level' }),
        block('bump', 'functionCall', {
          moduleId: SHARED_MODULE.id,
          method: 'bump',
          instanceId: 'shared',
        }),
        block('peek', 'functionCall', {
          moduleId: SHARED_MODULE.id,
          method: 'peek',
          instanceId: 'shared',
        }),
      ],
      [
        connection('c1', ['gate', 'v'], ['gate-trig', 'u']),
        connection('c2', ['gate-trig', 'trig'], ['bump', '__trigger']),
      ],
      {
        functionModules: [SHARED_MODULE],
        orderEdges: [orderEdge('ord_1', 'bump', 'peek')],
      },
    )
    const simulation = compile(project)
    simulation.advance(1)
    expect(simulation.getFrozenBlockIds()).toContain('bump')
    expect(simulation.getFrozenBlockIds()).not.toContain('peek')
    expect(outputOf(simulation, 'bump')).toBe(0)
    expect(outputOf(simulation, 'peek')).toBe(0)

    simulation.updateParams('gate', { value: 1 })
    simulation.advance(1)
    expect(outputOf(simulation, 'bump')).toBe(1)
    expect(outputOf(simulation, 'peek')).toBe(1)

    simulation.updateParams('gate', { value: 0 })
    simulation.advance(1)
    expect(simulation.getFrozenBlockIds()).toContain('bump')
    expect(simulation.getFrozenBlockIds()).not.toContain('peek')
    // bump 冻结保持输出，但 peek 仍按自己的根作用域执行并读到当前对象状态。
    expect(outputOf(simulation, 'bump')).toBe(1)
    expect(outputOf(simulation, 'peek')).toBe(1)
  })

  it('链式 / 扇出 / 汇入顺序及 debugStep 顺序遵循顺序连线', () => {
    const project = projectWith(
      [
        block('a', 'gain', { k: 1 }, { inputValues: { u: 1 } }),
        block('b', 'gain', { k: 1 }, { inputValues: { u: 1 } }),
        block('c', 'gain', { k: 1 }, { inputValues: { u: 1 } }),
        block('d', 'gain', { k: 1 }, { inputValues: { u: 1 } }),
      ],
      [],
      {
        orderEdges: [
          orderEdge('ord_ab', 'a', 'b'),
          orderEdge('ord_ac', 'a', 'c'),
          orderEdge('ord_bd', 'b', 'd'),
          orderEdge('ord_cd', 'c', 'd'),
        ],
      },
    )
    expect(errorsOf(project)).toEqual([])
    const simulation = compile(project)
    const order: string[] = []
    for (let index = 0; index < 4; index += 1) {
      const step = simulation.debugStep()
      if (step) {
        order.push(step.blockId)
      }
    }
    expect(order[0]).toBe('a')
    expect(order[order.length - 1]).toBe('d')
    expect(order.indexOf('b')).toBeLessThan(order.indexOf('d'))
    expect(order.indexOf('c')).toBeLessThan(order.indexOf('d'))
  })

  it('顺序连线不进入信号类型推导，也不增加引脚 / 端口错误', () => {
    const project = projectWith(
      [
        block('a', 'gain', { k: 2 }, { inputValues: { u: 1 } }),
        block('b', 'gain', { k: 3 }, { inputValues: { u: 1 } }),
      ],
      [],
      { orderEdges: [orderEdge('ord_1', 'a', 'b')] },
    )
    expect(errorsOf(project)).toEqual([])
    const audit = auditProjectOrder(project)
    expect(audit.ok).toBe(true)
    expect(audit.graphs[0]?.orderEdges).toHaveLength(1)
  })

  it('组件定义内部顺序连线展开为带前缀的 orderingDeps', () => {
    const component: ComponentDefinition = {
      id: 'order-inner',
      name: '内部顺序组件',
      description: '',
      inputs: [],
      outputs: [],
      params: [],
      blocks: [
        block('a', 'gain', { k: 2 }, { inputValues: { u: 1 } }),
        block('b', 'gain', { k: 3 }, { inputValues: { u: 1 } }),
      ],
      connections: [],
      orderEdges: [orderEdge('ord_inner', 'a', 'b')],
    }
    const project = projectWith(
      [block('inst', 'component', { componentId: component.id })],
      [],
      { components: [component] },
    )
    expect(errorsOf(project)).toEqual([])
    const expanded = expandProject(project)
    expect(expanded.orderingDeps).toContainEqual({
      sourceId: 'inst::a',
      targetId: 'inst::b',
    })
  })
})

describe('所有图内节点均可作为顺序端点', () => {
  it('示波器与数显笔也可作为顺序端点并展开为 orderingDeps', () => {
    const project = projectWith(
      [
        block('a', 'gain', { k: 2 }, { inputValues: { u: 1 } }),
        block('b', 'gain', { k: 3 }, { inputValues: { u: 1 } }),
        block('scope', 'scope', {}),
        block('probe', 'probe', { decimals: 3 }, { inputValues: { u: 1 } }),
      ],
      [],
      {
        orderEdges: [
          orderEdge('ord_as', 'a', 'scope'),
          orderEdge('ord_bp', 'b', 'probe'),
        ],
      },
    )
    expect(errorsOf(project)).toEqual([])
    const expanded = expandProject(project)
    expect(expanded.orderingDeps).toEqual(
      expect.arrayContaining([
        { sourceId: 'a', targetId: 'scope' },
        { sourceId: 'b', targetId: 'probe' },
      ]),
    )
  })
})

describe('组件实例复合顺序端点', () => {
  it('组件实例作为顺序端点时展开为内部全部块与外部节点的顺序约束', () => {
    const component: ComponentDefinition = {
      id: 'composite-order',
      name: '复合顺序组件',
      description: '',
      inputs: [],
      outputs: [],
      params: [],
      blocks: [
        block('a', 'gain', { k: 2 }, { inputValues: { u: 1 } }),
        block('b', 'gain', { k: 3 }, { inputValues: { u: 1 } }),
      ],
      connections: [],
    }
    const project = projectWith(
      [
        block('inst', 'component', { componentId: component.id }),
        block('x', 'gain', { k: 1 }, { inputValues: { u: 1 } }),
      ],
      [],
      {
        components: [component],
        orderEdges: [orderEdge('ord_inst_x', 'inst', 'x')],
      },
    )
    expect(errorsOf(project)).toEqual([])
    const expanded = expandProject(project)
    expect(expanded.orderingDeps).toEqual(
      expect.arrayContaining([
        { sourceId: 'inst::a', targetId: 'x' },
        { sourceId: 'inst::b', targetId: 'x' },
      ]),
    )
    const simulation = compile(project)
    const order: string[] = []
    for (let index = 0; index < 3; index += 1) {
      const step = simulation.debugStep()
      if (step) {
        order.push(step.blockId)
      }
    }
    expect(order).toHaveLength(3)
    expect(order[2]).toBe('x')
    expect(order.slice(0, 2).sort()).toEqual(['inst::a', 'inst::b'])
  })
})

describe('顺序连线校验与 constexpr 阶段', () => {
  it('校验自环、重复、重复 id 与缺失端点，并允许所有图内节点作为端点', () => {
    const component: ComponentDefinition = {
      id: 'c1',
      name: '组件',
      description: '',
      inputs: [],
      outputs: [],
      params: [],
      blocks: [],
      connections: [],
    }
    const project = projectWith(
      [
        block('a', 'gain', { k: 2 }, { inputValues: { u: 1 } }),
        block('b', 'gain', { k: 2 }, { inputValues: { u: 1 } }),
        block('scope', 'scope', {}),
      ],
      [],
      {
        components: [component],
        orderEdges: [
          orderEdge('self', 'a', 'a'),
          orderEdge('dup1', 'a', 'b'),
          orderEdge('dup2', 'a', 'b'),
          orderEdge('dup2', 'b', 'a'),
          orderEdge('missing', 'a', 'nope'),
          orderEdge('bad', 'scope', 'a'),
        ],
      },
    )
    const issues = validateProject(project)
    expect(hasCode(issues, 'order-self-loop')).toBe(true)
    expect(hasCode(issues, 'order-duplicate-edge')).toBe(true)
    expect(hasCode(issues, 'order-duplicate-id')).toBe(true)
    expect(hasCode(issues, 'order-endpoint-missing')).toBe(true)
    expect(hasCode(issues, 'order-endpoint-unsupported')).toBe(false)
    expect(checkOrderEdgeCandidate(project.blocks, [], [], [], 'a', 'a')).toContain('自身')
    expect(checkOrderEdgeCandidate(project.blocks, [], [], [], 'scope', 'a')).toBeNull()
  })

  it('含顺序边的环报错，候选连线预检拒绝成环；纯数据反馈环不受影响', () => {
    const project = projectWith(
      [
        block('src', 'constant', { value: 1 }),
        block('a', 'gain', { k: 2 }),
        block('b', 'gain', { k: 3 }),
      ],
      [
        connection('c1', ['src', 'v'], ['a', 'u']),
        connection('c2', ['a', 'y'], ['b', 'u']),
      ],
      { orderEdges: [orderEdge('ord_ba', 'b', 'a')] },
    )
    const issues = validateProject(project)
    expect(issues.some((issue) => issue.code === 'order-cycle')).toBe(true)
    expect(compileProject(project).simulation).toBeNull()

    // 候选连线 b → a 会成环，a → b 已存在既有依赖（冗余但不阻断）。
    expect(checkOrderEdgeCandidate(project.blocks, project.connections, [], [], 'b', 'a')).toContain(
      '环路',
    )
    expect(
      checkOrderEdgeCandidate(project.blocks, project.connections, [], [], 'a', 'b'),
    ).toBeNull()

    const dataFeedback = projectWith(
      [
        block('one', 'constant', { value: 1 }),
        block('sum', 'sum', { signs: [1, 1, 0, 0] }),
      ],
      [
        connection('c1', ['one', 'v'], ['sum', 'a']),
        connection('c2', ['sum', 'y'], ['sum', 'b']),
      ],
    )
    expect(errorsOf(dataFeedback)).toEqual([])
    const simulation = compile(dataFeedback)
    simulation.advance(2)
    expect(outputOf(simulation, 'sum')).toBeGreaterThan(0)
  })

  it('冗余顺序连线产生 warning 但不阻断运行', () => {
    const project = projectWith(
      [
        block('src', 'constant', { value: 1 }),
        block('a', 'gain', { k: 2 }),
        block('b', 'gain', { k: 3 }),
      ],
      [
        connection('c1', ['src', 'v'], ['a', 'u']),
        connection('c2', ['a', 'y'], ['b', 'u']),
      ],
      { orderEdges: [orderEdge('ord_ab', 'a', 'b')] },
    )
    const issues = validateProject(project)
    expect(hasCode(issues, 'order-redundant')).toBe(true)
    expect(issues.filter((issue) => issue.severity === 'error')).toEqual([])
    expect(compileProject(project).simulation).not.toBeNull()
  })

  it('constexpr 节点之间允许顺序连线；constexpr → 调度节点允许并提示冗余；调度节点 → constexpr 报错', () => {
    const constexprPair = projectWith(
      [
        block('c2', 'constant', { value: 2 }),
        block('c1', 'constant', { value: 1 }),
      ],
      [],
      { orderEdges: [orderEdge('ord_c', 'c1', 'c2')] },
    )
    expect(errorsOf(constexprPair)).toEqual([])
    const expanded = expandProject(constexprPair)
    const c1 = expanded.blocks.find((entry) => entry.id === 'c1')
    const c2 = expanded.blocks.find((entry) => entry.id === 'c2')
    expect(c1 && c2).toBeTruthy()
    const simulation = compile(constexprPair)
    const runtimeC1 = simulation.blocks.find((entry) => entry.id === 'c1')
    const runtimeC2 = simulation.blocks.find((entry) => entry.id === 'c2')
    expect(runtimeC1?.topoIndex).toBeLessThan(runtimeC2?.topoIndex ?? -1)

    const forward = projectWith(
      [
        block('c', 'constant', { value: 1 }),
        block('g', 'gain', { k: 2 }, { inputValues: { u: 1 } }),
      ],
      [],
      { orderEdges: [orderEdge('ord_cg', 'c', 'g')] },
    )
    const forwardIssues = validateProject(forward)
    expect(forwardIssues.filter((issue) => issue.severity === 'error')).toEqual([])
    expect(hasCode(forwardIssues, 'order-cross-phase-redundant')).toBe(true)

    const backward = projectWith(
      [
        block('c', 'constant', { value: 1 }),
        block('g', 'gain', { k: 2 }, { inputValues: { u: 1 } }),
      ],
      [],
      { orderEdges: [orderEdge('ord_gc', 'g', 'c')] },
    )
    expect(hasCode(validateProject(backward), 'order-backward-from-scheduled-to-constexpr')).toBe(true)
  })

  it('标记 constexpr 但未被实际折叠的节点按普通调度节点处理', () => {
    const project = projectWith(
      [
        block('clock', 'clock', {}),
        block('g', 'gain', { k: 2 }, { inputValues: { u: 1 }, constexpr: true }),
      ],
      [connection('c_clock_g', ['clock', 't'], ['g', 'u'])],
      { orderEdges: [orderEdge('ord_clock_g', 'clock', 'g')] },
    )
    const issues = validateProject(project)
    expect(issues.filter((issue) => issue.severity === 'error')).toEqual([])
    expect(issues.some((issue) => issue.code === 'order-backward-from-scheduled-to-constexpr')).toBe(
      false,
    )
  })
})

describe('严判 / 松判执行顺序判定', () => {
  it('松判不报并列歧义；严判对并列零入度节点报错，补 order 连线后通过', () => {
    const blocks = [
      block('a', 'gain', { k: 2 }, { inputValues: { u: 1 } }),
      block('b', 'gain', { k: 3 }, { inputValues: { u: 1 } }),
    ]
    const loose = projectWith(blocks)
    expect(getPolicy(loose)).toBe('loose')
    expect(validateProject(loose).filter((issue) => issue.severity === 'error')).toEqual([])
    const looseAudit = auditProjectOrder(loose)
    expect(looseAudit.ok).toBe(true)
    expect(looseAudit.graphs[0]?.unique).toBe(false)

    const strict = projectWith(blocks, [], { orderPolicy: 'strict' })
    const strictIssues = validateProject(strict)
    const ambiguity = strictIssues.find((issue) => issue.code === 'order-ambiguous')
    expect(ambiguity?.message).toContain('严判失败')
    expect(ambiguity?.blockIds).toEqual(['a', 'b'])
    expect(compileProject(strict).simulation).toBeNull()

    const fixed = projectWith(blocks, [], {
      orderPolicy: 'strict',
      orderEdges: [orderEdge('ord_ab', 'a', 'b')],
    })
    expect(validateProject(fixed).filter((issue) => issue.severity === 'error')).toEqual([])
    const simulation = compile(fixed)
    expect(simulation.debugStep()?.blockId).toBe('a')
    expect(simulation.debugStep()?.blockId).toBe('b')
  })

  it('严判把组件实例作为父图复合节点参与唯一性检查', () => {
    const component: ComponentDefinition = {
      id: 'strict-comp',
      name: '组件',
      description: '',
      inputs: [],
      outputs: [],
      params: [],
      blocks: [],
      connections: [],
    }
    const project = projectWith(
      [
        block('inst', 'component', { componentId: component.id }),
        block('g', 'gain', { k: 2 }, { inputValues: { u: 1 } }),
      ],
      [],
      { components: [component], orderPolicy: 'strict' },
    )
    const issues = validateProject(project)
    const ambiguity = issues.find((issue) => issue.code === 'order-ambiguous')
    expect(ambiguity?.blockIds).toEqual(['inst', 'g'])
  })

  it('严判同时检查 constexpr 阶段与逐拍调度阶段', () => {
    const strictConstexpr = projectWith(
      [
        block('c1', 'constant', { value: 1 }),
        block('c2', 'constant', { value: 2 }),
      ],
      [],
      { orderPolicy: 'strict' },
    )
    const issues = validateProject(strictConstexpr)
    expect(issues.some((issue) => issue.code === 'order-ambiguous')).toBe(true)
    const added = projectWith(
      strictConstexpr.blocks,
      [],
      { orderPolicy: 'strict', orderEdges: [orderEdge('ord_c', 'c1', 'c2')] },
    )
    expect(validateProject(added).filter((issue) => issue.severity === 'error')).toEqual([])
    const report = auditProjectOrder(added)
    expect(report.graphs[0]?.phases.find((phase) => phase.phase === 'constexpr')?.unique).toBe(true)
    expect(report.graphs[0]?.phases.find((phase) => phase.phase === 'scheduled')?.unique).toBe(true)
  })
})

function getPolicy(project: Project): string {
  return project.orderPolicy ?? 'loose'
}

describe('顺序连线与工程设置 store', () => {
  it('添加 / 删除顺序连线、撤销重做与删除节点级联清理', () => {
    const store = useProjectStore.getState()
    store.loadProject(
      projectWith([
        block('a', 'gain', { k: 2 }, { inputValues: { u: 1 } }),
        block('b', 'gain', { k: 3 }, { inputValues: { u: 1 } }),
      ]),
    )
    const edgeId = useProjectStore.getState().addOrderEdge('a', 'b')
    expect(edgeId).toBeTruthy()
    expect(useProjectStore.getState().project.orderEdges).toEqual([
      { id: edgeId, from: 'a', to: 'b' },
    ])
    expect(useProjectStore.getState().selectedOrderEdgeId).toBe(edgeId)
    useProjectStore.getState().removeOrderEdges([edgeId as string])
    expect(useProjectStore.getState().project.orderEdges ?? []).toEqual([])
    useProjectStore.getState().undo()
    expect(useProjectStore.getState().project.orderEdges).toHaveLength(1)
    useProjectStore.getState().redo()
    expect(useProjectStore.getState().project.orderEdges ?? []).toEqual([])

    useProjectStore.getState().addOrderEdge('a', 'b')
    useProjectStore.getState().removeBlocks(['a'])
    expect(useProjectStore.getState().project.orderEdges ?? []).toEqual([])
  })

  it('复制选区只保留并重映射两端都被复制的顺序连线，删除节点清理选中顺序连线', () => {
    useProjectStore.getState().loadProject(
      projectWith(
        [
          block('a', 'gain', { k: 2 }, { inputValues: { u: 1 } }),
          block('b', 'gain', { k: 3 }, { inputValues: { u: 1 } }),
        ],
        [],
        { orderEdges: [orderEdge('ord_ab', 'a', 'b')] },
      ),
    )
    const [copyA] = useProjectStore.getState().duplicateBlocks(['a'])
    expect(copyA).toBeTruthy()
    expect(useProjectStore.getState().project.orderEdges).toHaveLength(1)

    const copies = useProjectStore.getState().duplicateBlocks(['a', 'b'])
    expect(copies).toHaveLength(2)
    const edges = useProjectStore.getState().project.orderEdges ?? []
    expect(edges).toHaveLength(2)
    expect(edges[1]).toMatchObject({ from: copies[0], to: copies[1] })
    expect(edges[1]?.id).not.toBe('ord_ab')

    useProjectStore.getState().loadProject(
      projectWith(
        [
          block('a', 'gain', { k: 2 }, { inputValues: { u: 1 } }),
          block('b', 'gain', { k: 3 }, { inputValues: { u: 1 } }),
        ],
        [],
        { orderEdges: [orderEdge('ord_ab', 'a', 'b')] },
      ),
    )
    useProjectStore.getState().selectOrderEdge('ord_ab')
    useProjectStore.getState().removeBlocks(['a'])
    expect(useProjectStore.getState().project.orderEdges ?? []).toEqual([])
    expect(useProjectStore.getState().selectedOrderEdgeId).toBeNull()
  })

  it('从选区创建组件时迁移内部顺序连线并清理父图关联顺序连线', () => {
    useProjectStore.getState().loadProject(
      projectWith(
        [
          block('a', 'gain', { k: 2 }, { inputValues: { u: 1 } }),
          block('b', 'gain', { k: 3 }, { inputValues: { u: 1 } }),
          block('c', 'gain', { k: 4 }, { inputValues: { u: 1 } }),
        ],
        [],
        {
          orderEdges: [
            orderEdge('ord_ab', 'a', 'b'),
            orderEdge('ord_bc', 'b', 'c'),
          ],
        },
      ),
    )
    useProjectStore.getState().selectBlocks(['a', 'b'])
    const result = useProjectStore.getState().createComponentFromSelection()
    expect(result.ok).toBe(true)
    const state = useProjectStore.getState()
    const component = state.project.components[state.project.components.length - 1]
    expect(component?.orderEdges).toEqual([orderEdge('ord_ab', 'a', 'b')])
    expect(state.project.orderEdges ?? []).toEqual([])
  })

  it('setOrderPolicy 记录严判并支持撤销', () => {
    useProjectStore.getState().loadProject(projectWith([]))
    useProjectStore.getState().setOrderPolicy('strict')
    expect(useProjectStore.getState().project.orderPolicy).toBe('strict')
    useProjectStore.getState().undo()
    expect(useProjectStore.getState().project.orderPolicy ?? 'loose').toBe('loose')
  })
})

describe('CLI check order', () => {
  let workDir = ''
  const writeFile = (name: string, content: unknown): string => {
    if (!workDir) {
      workDir = mkdtempSync(join(tmpdir(), 'loopsong-order-cli-'))
    }
    const path = join(workDir, name)
    writeFileSync(path, JSON.stringify(content), 'utf8')
    return path
  }
  afterEach(() => {
    if (workDir) {
      rmSync(workDir, { recursive: true, force: true })
      workDir = ''
    }
    vi.restoreAllMocks()
  })

  it('check order 支持 auto / strict / loose 与 JSON 输出，返回码正确', async () => {
    const raw = projectWith([
      block('a', 'gain', { k: 2 }, { inputValues: { u: 1 } }),
      block('b', 'gain', { k: 3 }, { inputValues: { u: 1 } }),
    ])
    const path = writeFile('loose.json', raw)
    const strictJson = join(workDir, 'strict.json')
    expect(
      await runSimulationCli([
        'check',
        'order',
        '-p',
        path,
        '--strict',
        '--json',
        strictJson,
        '--quiet',
      ]),
    ).toBe(1)
    const strictPayload = JSON.parse(readFileSync(strictJson, 'utf8')) as {
      policy: string
      policySource: string
      ok: boolean
      graphs: Array<{
        phases: Array<{
          phase: string
          unique: boolean
          ambiguities: Array<{ ready: string[] }>
        }>
      }>
      issues: OrderAuditIssue[]
    }
    expect(strictPayload.policy).toBe('strict')
    expect(strictPayload.policySource).toBe('cli')
    expect(strictPayload.ok).toBe(false)
    console.log('STRICT_ISSUES', JSON.stringify(strictPayload.issues))
    expect(strictPayload.issues.some((issue) => issue.code === 'order-ambiguous')).toBe(true)
    const scheduled = strictPayload.graphs[0]?.phases.find((phase) => phase.phase === 'scheduled')
    expect(scheduled?.unique).toBe(false)
    expect(scheduled?.ambiguities[0]?.ready).toEqual(['a', 'b'])

    const looseJson = join(workDir, 'loose-result.json')
    expect(
      await runSimulationCli([
        'check',
        'order',
        '-p',
        path,
        '--json',
        looseJson,
        '--quiet',
      ]),
    ).toBe(0)
    const loosePayload = JSON.parse(readFileSync(looseJson, 'utf8')) as {
      policy: string
      ok: boolean
    }
    expect(loosePayload.policy).toBe('loose')
    expect(loosePayload.ok).toBe(true)

    // 工程自身 orderPolicy=strict 且补了顺序连线后通过
    const fixed = projectWith(raw.blocks, [], {
      orderPolicy: 'strict',
      orderEdges: [orderEdge('ord_ab', 'a', 'b')],
    })
    const fixedPath = writeFile('strict-fixed.json', fixed)
    expect(await runSimulationCli(['check', 'order', '-p', fixedPath, '--quiet'])).toBe(0)
    const validateJson = join(workDir, 'validate.json')
    expect(
      await runSimulationCli([
        'check',
        'validate',
        '-p',
        fixedPath,
        '--json',
        validateJson,
        '--quiet',
      ]),
    ).toBe(0)
    const validatePayload = JSON.parse(readFileSync(validateJson, 'utf8')) as {
      order: { policy: string; ok: boolean }
    }
    expect(validatePayload.order).toMatchObject({ policy: 'strict', ok: true })
  })

  it('check validate 在严判失败时返回 1，autolayout 保留 orderEdges / orderPolicy', async () => {
    const raw = projectWith(
      [
        block('c1', 'constant', { value: 1 }),
        block('c2', 'constant', { value: 2 }),
        block('a', 'gain', { k: 2 }, { inputValues: { u: 1 } }),
        block('b', 'gain', { k: 3 }, { inputValues: { u: 1 } }),
      ],
      [],
      {
        orderPolicy: 'strict',
        orderEdges: [orderEdge('ord_c', 'c1', 'c2')],
      },
    )
    const path = writeFile('strict-ambiguous.json', raw)
    const validateJson = join(workDir, 'validate-fail.json')
    expect(
      await runSimulationCli([
        'check',
        'validate',
        '-p',
        path,
        '--json',
        validateJson,
        '--quiet',
      ]),
    ).toBe(1)
    const payload = JSON.parse(readFileSync(validateJson, 'utf8')) as {
      ok: boolean
      order: { ok: boolean }
    }
    expect(payload.ok).toBe(false)
    expect(payload.order.ok).toBe(false)

    // 用 autolayout 写回后，orderEdges / orderPolicy 保留
    const outPath = join(workDir, 'layout.json')
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => undefined)
    expect(
      await runSimulationCli([
        'check',
        'autolayout',
        '-p',
        path,
        '--out',
        outPath,
        '--quiet',
      ]),
    ).toBe(0)
    logSpy.mockRestore()
    const laidOut = JSON.parse(readFileSync(outPath, 'utf8')) as {
      orderPolicy?: string
      orderEdges?: OrderEdge[]
    }
    expect(laidOut.orderPolicy).toBe('strict')
    expect(laidOut.orderEdges).toEqual([orderEdge('ord_c', 'c1', 'c2')])
  })
})
