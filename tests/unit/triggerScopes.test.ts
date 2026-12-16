import { describe, expect, it } from 'vitest'
import { getDefinitionForBlock } from '../../src/components/definitions'
import { compileProject } from '../../src/engine/compile'
import type { Simulation } from '../../src/engine/simulation'
import type {
  BlockInstance,
  ComponentDefinition,
  Connection,
  FunctionModuleDefinition,
  Project,
} from '../../src/schema/project'
import { validateProject } from '../../src/schema/validate'
import { useProjectStore } from '../../src/store/projectStore'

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
  extra: Partial<Project> = {},
): Project {
  return {
    version: 1,
    meta: { name: 'trigger-scopes', createdAt: '', updatedAt: '' },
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

const COUNTER_MODULE: FunctionModuleDefinition = {
  id: 'test.counter',
  name: '计数器',
  description: '',
  libraryId: 'test',
  libraryName: '测试',
  source: `function init() {
  this.count = 0
}

function bump() {
  this.count += 1
  return this.count
}

function get() {
  return { count: this.count }
}

module.exports = { init, bump, get }`,
  params: [],
  methods: [
    {
      name: 'bump',
      label: 'bump',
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

describe('触发作用域与 __done', () => {
  it('未接 __trigger 的节点没有 __done；接入后定义中出现 __done 输出', () => {
    const rootBlock = block('gain', 'gain', { k: 2 })
    const rootDef = getDefinitionForBlock(rootBlock, [])
    expect(rootDef?.inputs.some((port) => port.id === '__trigger')).toBe(true)
    expect(rootDef?.outputs.some((port) => port.id === '__done')).toBe(false)

    const gatedDef = getDefinitionForBlock(rootBlock, [], [], { includeDone: true })
    expect(gatedDef?.outputs.find((port) => port.id === '__done')?.kind).toBe('trigger')
  })

  it('A.__done → B.__trigger → C.__trigger 同 tick 顺序执行，触发为低整链冻结且数据输出保持', () => {
    const simulation = compile(
      projectWith(
        [
          block('src', 'constant', { value: 5 }),
          block('gate', 'constant', { value: 0 }),
          block('gate-trig', 'triggerOut', { mode: 'level' }),
          block('A', 'gain', { k: 2 }),
          block('B', 'gain', { k: 3 }),
          block('C', 'gain', { k: 4 }),
        ],
        [
          connection('c0', ['src', 'v'], ['A', 'u']),
          connection('c1', ['gate', 'v'], ['gate-trig', 'u']),
          connection('c2', ['gate-trig', 'trig'], ['A', '__trigger']),
          connection('c3', ['A', 'y'], ['B', 'u']),
          connection('c4', ['B', 'y'], ['C', 'u']),
          connection('c5', ['A', '__done'], ['B', '__trigger']),
          connection('c6', ['B', '__done'], ['C', '__trigger']),
        ],
      ),
    )
    // 未接 __trigger 的块没有 __done 端口；作用域节点有 __done。
    expect(simulation.blocks.find((entry) => entry.id === 'src')?.outputPortIds).not.toContain(
      '__done',
    )
    expect(simulation.blocks.find((entry) => entry.id === 'A')?.outputPortIds).toContain('__done')
    expect(simulation.blocks.find((entry) => entry.id === 'B')?.outputPortIds).toContain('__done')

    simulation.advance(2)
    expect(simulation.getFrozenBlockIds()).toEqual(expect.arrayContaining(['A', 'B', 'C']))
    expect(outputOf(simulation, 'A')).toBe(0)
    expect(outputOf(simulation, 'A', '__done')).toBe(0)

    simulation.updateParams('gate', { value: 1 })
    simulation.advance(1)
    // 同 tick 内 A → B → C 顺序传播；B / C 读取的是本 tick 上游刚写入的值。
    expect(outputOf(simulation, 'A')).toBe(10)
    expect(outputOf(simulation, 'B')).toBe(30)
    expect(outputOf(simulation, 'C')).toBe(120)
    expect(outputOf(simulation, 'A', '__done')).toBe(1)
    expect(outputOf(simulation, 'B', '__done')).toBe(1)
    expect(outputOf(simulation, 'C', '__done')).toBe(1)

    simulation.updateParams('gate', { value: 0 })
    simulation.updateParams('src', { value: 7 })
    simulation.advance(2)
    // 触发为低：整链冻结、不读取输入、数据输出保持上一拍；完成输出无效。
    for (const id of ['A', 'B', 'C']) {
      expect(simulation.getFrozenBlockIds()).toContain(id)
      expect(outputOf(simulation, id, '__done')).toBe(0)
    }
    expect(outputOf(simulation, 'A')).toBe(10)
    expect(outputOf(simulation, 'B')).toBe(30)
    expect(outputOf(simulation, 'C')).toBe(120)

    simulation.updateParams('gate', { value: 1 })
    simulation.advance(1)
    expect(outputOf(simulation, 'A')).toBe(14)
    expect(outputOf(simulation, 'B')).toBe(42)
    expect(outputOf(simulation, 'C')).toBe(168)
  })

  it('__done 扇出到多个下游：上游只执行一次，各分支同 tick 执行', () => {
    const simulation = compile(
      projectWith(
        [
          block('gate', 'constant', { value: 0 }),
          block('gate-trig', 'triggerOut', { mode: 'level' }),
          block('A', 'functionCall', {
            moduleId: COUNTER_MODULE.id,
            method: 'bump',
            instanceId: 'a',
          }),
          block('B', 'functionCall', {
            moduleId: COUNTER_MODULE.id,
            method: 'bump',
            instanceId: 'b',
          }),
          block('C', 'functionCall', {
            moduleId: COUNTER_MODULE.id,
            method: 'bump',
            instanceId: 'c',
          }),
        ],
        [
          connection('c0', ['gate', 'v'], ['gate-trig', 'u']),
          connection('c1', ['gate-trig', 'trig'], ['A', '__trigger']),
          connection('c2', ['A', '__done'], ['B', '__trigger']),
          connection('c3', ['A', '__done'], ['C', '__trigger']),
        ],
        { functionModules: [COUNTER_MODULE] },
      ),
    )
    simulation.updateParams('gate', { value: 1 })
    simulation.advance(3)
    expect(outputOf(simulation, 'A')).toBe(3)
    expect(outputOf(simulation, 'B')).toBe(3)
    expect(outputOf(simulation, 'C')).toBe(3)
  })

  it('同一个 __trigger 连接多个触发来源被校验拒绝（不允许作用域汇合）', () => {
    const project = projectWith(
      [
        block('a', 'triggerStart'),
        block('b', 'triggerClock', { period: 10, offset: 0 }),
        block('gain', 'gain', { k: 2 }),
      ],
      [
        connection('c1', ['a', 'trig'], ['gain', '__trigger']),
        connection('c2', ['b', 'trig'], ['gain', '__trigger']),
      ],
    )
    const messages = validateProject(project).map((issue) => issue.message)
    expect(messages.some((message) => message.includes('作用域汇合'))).toBe(true)
  })

  it('包含触发依赖边的环被拒绝；纯数据反馈环仍允许并自动延迟一拍', () => {
    const triggerCycle = projectWith(
      [
        block('start', 'triggerStart'),
        block('k', 'constant', { value: 2 }),
        block('A', 'gain', { k: 2 }),
        block('B', 'gain', { k: 3 }),
      ],
      [
        connection('c0', ['start', 'trig'], ['A', '__trigger']),
        connection('c1', ['A', '__done'], ['B', '__trigger']),
        connection('c2', ['B', 'y'], ['A', 'u']),
        connection('c3', ['k', 'v'], ['B', 'u']),
      ],
    )
    const cycleIssues = validateProject(triggerCycle).filter((issue) =>
      issue.message.includes('触发依赖不能形成环路'),
    )
    expect(cycleIssues.length).toBeGreaterThan(0)
    const compiled = compileProject(triggerCycle)
    expect(compiled.simulation).toBeNull()

    // 纯数据反馈环：积分器 → 增益 → 积分器，无触发边，应正常编译并由回边延迟一拍。
    const dataLoop = projectWith(
      [
        block('k', 'constant', { value: 1 }),
        block('gain', 'gain', { k: 1 }),
        block('sum', 'sum', { signs: [1, 1, 0, 0] }),
        block('int', 'integrator', { initial: 0 }),
      ],
      [
        connection('c1', ['k', 'v'], ['sum', 'a']),
        connection('c2', ['int', 'y'], ['sum', 'b']),
        connection('c3', ['sum', 'y'], ['gain', 'u']),
        connection('c4', ['gain', 'y'], ['int', 'u']),
      ],
    )
    expect(validateProject(dataLoop).filter((issue) => issue.severity === 'error')).toEqual([])
    const simulation = compile(dataLoop)
    simulation.advance(2)
    expect(outputOf(simulation, 'int')).toBeGreaterThan(0)
  })

  it('触发源被 __trigger 门控后冻结时，其触发输出清零而不会误触发下游', () => {
    const simulation = compile(
      projectWith(
        [
          block('gate', 'constant', { value: 0 }),
          block('gate-trig', 'triggerOut', { mode: 'level' }),
          block('src', 'constant', { value: 1 }),
          block('inner-trig', 'triggerOut', { mode: 'level' }),
          block('gain', 'gain', { k: 2 }),
        ],
        [
          connection('c0', ['gate', 'v'], ['gate-trig', 'u']),
          connection('c1', ['gate-trig', 'trig'], ['inner-trig', '__trigger']),
          connection('c2', ['src', 'v'], ['inner-trig', 'u']),
          connection('c3', ['inner-trig', 'trig'], ['gain', '__trigger']),
          connection('c4', ['src', 'v'], ['gain', 'u']),
        ],
      ),
    )
    simulation.advance(1)
    expect(simulation.getFrozenBlockIds()).toEqual(expect.arrayContaining(['inner-trig', 'gain']))
    expect(outputOf(simulation, 'inner-trig')).toBe(0)
    expect(outputOf(simulation, 'inner-trig', '__done')).toBe(0)
    expect(outputOf(simulation, 'gain')).toBe(0)
  })
})

describe('组件作用域与 __done', () => {
  function integralComponent(id: string): ComponentDefinition {
    return {
      id,
      name: '积分组件',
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

  it('组件实例接入 __trigger：内部图继承作用域，组件实例提供 __done', () => {
    const component = integralComponent('scope-integral')
    const simulation = compile(
      projectWith(
        [
          block('u', 'constant', { value: 1 }),
          block('gate', 'constant', { value: 0 }),
          block('gate-trig', 'triggerOut', { mode: 'level' }),
          block('inst', 'component', { componentId: component.id }),
        ],
        [
          connection('c1', ['u', 'v'], ['inst', 'in1']),
          connection('c2', ['gate', 'v'], ['gate-trig', 'u']),
          connection('c3', ['gate-trig', 'trig'], ['inst', '__trigger']),
        ],
        { components: [component] },
      ),
    )
    expect(simulation.blocks.find((entry) => entry.id === 'inst')?.outputPortIds).toEqual([
      '__done',
    ])
    simulation.advance(3)
    expect(outputOf(simulation, 'inst', '__done')).toBe(0)
    expect(outputOf(simulation, 'inst::out')).toBe(0)
    simulation.updateParams('gate', { value: 1 })
    simulation.advance(2)
    expect(outputOf(simulation, 'inst::out')).toBeCloseTo(2 * DT, 12)
    expect(outputOf(simulation, 'inst', '__done')).toBe(1)
  })

  it('组件外层冻结冻结全部内部块并清零组件 __done；下游作用域随 __done 冻结', () => {
    const component = integralComponent('scope-integral-2')
    const simulation = compile(
      projectWith(
        [
          block('u', 'constant', { value: 1 }),
          block('gate', 'constant', { value: 0 }),
          block('gate-trig', 'triggerOut', { mode: 'level' }),
          block('inst', 'component', { componentId: component.id }),
          block('B', 'gain', { k: 2 }),
        ],
        [
          connection('c1', ['u', 'v'], ['inst', 'in1']),
          connection('c2', ['gate', 'v'], ['gate-trig', 'u']),
          connection('c3', ['gate-trig', 'trig'], ['inst', '__trigger']),
          connection('c4', ['inst', 'out1'], ['B', 'u']),
          connection('c5', ['inst', '__done'], ['B', '__trigger']),
        ],
        { components: [component] },
      ),
    )

    simulation.advance(3)
    expect(simulation.getFrozenBlockIds()).toEqual(
      expect.arrayContaining(['inst', 'inst::int', 'inst::out', 'B']),
    )
    expect(outputOf(simulation, 'inst', '__done')).toBe(0)
    expect(outputOf(simulation, 'inst::out')).toBe(0)
    expect(outputOf(simulation, 'B')).toBe(0)

    simulation.updateParams('gate', { value: 1 })
    simulation.advance(2)
    expect(outputOf(simulation, 'inst::out')).toBeCloseTo(2 * DT, 12)
    expect(outputOf(simulation, 'inst', '__done')).toBe(1)
    // B 在组件内部执行完成后的同一 tick 读取组件输出。
    expect(outputOf(simulation, 'B')).toBeCloseTo(4 * DT, 12)
    expect(outputOf(simulation, 'B', '__done')).toBe(1)

    simulation.updateParams('gate', { value: 0 })
    simulation.updateParams('u', { value: 5 })
    simulation.advance(2)
    expect(outputOf(simulation, 'inst::out')).toBeCloseTo(2 * DT, 12)
    expect(outputOf(simulation, 'B')).toBeCloseTo(4 * DT, 12)
    expect(outputOf(simulation, 'inst', '__done')).toBe(0)
    expect(outputOf(simulation, 'B', '__done')).toBe(0)
  })

  it('组件内部触发链形成嵌套子作用域，外层冻结时全部冻结', () => {
    const component: ComponentDefinition = {
      id: 'inner-chain',
      name: '内部触发链组件',
      description: '',
      inputs: [{ id: 'in1', label: 'u' }],
      outputs: [{ id: 'out1', label: 'y' }],
      params: [],
      blocks: [
        block('in', 'componentInput', { portId: 'in1' }),
        block('one', 'constant', { value: 1 }),
        block('local-trig', 'triggerOut', { mode: 'level' }),
        block('A', 'gain', { k: 2 }),
        block('B', 'gain', { k: 3 }),
        block('out', 'componentOutput', { portId: 'out1' }),
      ],
      connections: [
        connection('c0', ['one', 'v'], ['local-trig', 'u']),
        connection('c1', ['in', 'y'], ['A', 'u']),
        connection('c2', ['A', 'y'], ['B', 'u']),
        connection('c3', ['B', 'y'], ['out', 'u']),
        connection('c4', ['local-trig', 'trig'], ['A', '__trigger']),
        connection('c5', ['A', '__done'], ['B', '__trigger']),
      ],
    }
    const simulation = compile(
      projectWith(
        [
          block('u', 'constant', { value: 5 }),
          block('gate', 'constant', { value: 0 }),
          block('gate-trig', 'triggerOut', { mode: 'level' }),
          block('inst', 'component', { componentId: component.id }),
        ],
        [
          connection('c1', ['u', 'v'], ['inst', 'in1']),
          connection('c2', ['gate', 'v'], ['gate-trig', 'u']),
          connection('c3', ['gate-trig', 'trig'], ['inst', '__trigger']),
        ],
        { components: [component] },
      ),
    )
    simulation.advance(2)
    expect(simulation.getFrozenBlockIds()).toEqual(
      expect.arrayContaining(['inst::A', 'inst::B', 'inst']),
    )
    expect(outputOf(simulation, 'inst::out')).toBe(0)

    simulation.updateParams('gate', { value: 1 })
    simulation.advance(1)
    // A 由组件内部触发源触发，并继承外层组件作用域；B 由 A.__done 触发并继承外层作用域。
    expect(outputOf(simulation, 'inst::A')).toBe(10)
    expect(outputOf(simulation, 'inst::B')).toBe(30)
    expect(outputOf(simulation, 'inst::out')).toBe(30)
    expect(outputOf(simulation, 'inst', '__done')).toBe(1)

    simulation.updateParams('gate', { value: 0 })
    simulation.advance(1)
    expect(simulation.getFrozenBlockIds()).toEqual(
      expect.arrayContaining(['inst::A', 'inst::B', 'inst']),
    )
    expect(outputOf(simulation, 'inst::out')).toBe(30)
    expect(outputOf(simulation, 'inst', '__done')).toBe(0)
  })
})

describe('触发作用域连线维护', () => {
  it('断开 __trigger 后自动连锁清理已失效的 __done 下游连线，并支持撤销', () => {
    const project = projectWith(
      [
        block('trig', 'triggerStart'),
        block('A', 'gain', { k: 2 }),
        block('B', 'gain', { k: 3 }),
        block('C', 'gain', { k: 4 }),
        block('src', 'constant', { value: 1 }),
      ],
      [
        connection('c0', ['src', 'v'], ['A', 'u']),
        connection('c1', ['src', 'v'], ['B', 'u']),
        connection('c2', ['src', 'v'], ['C', 'u']),
        connection('c3', ['trig', 'trig'], ['A', '__trigger']),
        connection('c4', ['A', '__done'], ['B', '__trigger']),
        connection('c5', ['B', '__done'], ['C', '__trigger']),
      ],
    )
    const store = useProjectStore.getState()
    store.loadProject(project)
    useProjectStore.getState().removeConnections(['c3'])
    const remaining = useProjectStore
      .getState()
      .project.connections.map((entry) => entry.id)
      .sort()
    expect(remaining).toEqual(['c0', 'c1', 'c2'])
    useProjectStore.getState().undo()
    expect(
      useProjectStore
        .getState()
        .project.connections.map((entry) => entry.id)
        .sort(),
    ).toEqual(['c0', 'c1', 'c2', 'c3', 'c4', 'c5'])
  })

  it('切换 getter 输出字段时自动断开被取消字段的连线', () => {
    const project = projectWith(
      [
        block('clk', 'triggerClock', { period: 1, offset: 0 }),
        block('update', 'functionCall', {
          moduleId: 'builtin.module.pid',
          method: 'update',
        }),
        block('get', 'functionCall', {
          moduleId: 'builtin.module.pid',
          method: 'get',
          outputs: ['output', 'previousError'],
        }),
        block('scope', 'scope', {}),
      ],
      [
        connection('c0', ['clk', 'trig'], ['update', '__trigger']),
        connection('c1', ['update', '__done'], ['get', '__trigger']),
        connection('c2', ['get', 'output'], ['scope', 'ch1']),
        connection('c3', ['get', 'previousError'], ['scope', 'ch2']),
      ],
    )
    const store = useProjectStore.getState()
    store.loadProject(project)
    useProjectStore.getState().updateGetterOutputs('get', ['output'])
    const state = useProjectStore.getState()
    expect(state.project.connections.map((entry) => entry.id).sort()).toEqual(['c0', 'c1', 'c2'])
    const getBlock = state.project.blocks.find((entry) => entry.id === 'get')
    expect(getBlock?.params.outputs).toEqual(['output'])
  })
})

describe('触发转数据与跨作用域 bool 标志', () => {
  it('triggerToData 显式把触发转换为数值 0 / 1，可参与数值运算', () => {
    const simulation = compile(
      projectWith(
        [
          block('gate', 'constant', { value: 0 }),
          block('trig', 'triggerOut', { mode: 'level' }),
          block('toData', 'triggerToData'),
          block('gain', 'gain', { k: 5 }),
        ],
        [
          connection('c1', ['gate', 'v'], ['trig', 'u']),
          connection('c2', ['trig', 'trig'], ['toData', 'trig']),
          connection('c3', ['toData', 'y'], ['gain', 'u']),
        ],
      ),
    )
    simulation.advance(1)
    expect(outputOf(simulation, 'toData')).toBe(0)
    expect(outputOf(simulation, 'gain')).toBe(0)
    simulation.updateParams('gate', { value: 1 })
    simulation.advance(1)
    expect(outputOf(simulation, 'toData')).toBe(1)
    expect(outputOf(simulation, 'gain')).toBe(5)
  })

  it('跨作用域条件通过 bool 标志 + 逻辑运算 + triggerOut 解耦，不汇合多个触发来源', () => {
    const simulation = compile(
      projectWith(
        [
          block('gateA', 'constant', { value: 1 }),
          block('gateB', 'constant', { value: 0 }),
          block('one', 'constant', { value: 1 }),
          block('trigA', 'triggerOut', { mode: 'level' }),
          block('trigB', 'triggerOut', { mode: 'level' }),
          block('logicAnd', 'and'),
          block('combine', 'triggerOut', { mode: 'level' }),
          block('X', 'integrator', { initial: 0 }),
        ],
        [
          connection('c0', ['one', 'v'], ['X', 'u']),
          connection('c1', ['gateA', 'v'], ['trigA', 'u']),
          connection('c2', ['gateB', 'v'], ['trigB', 'u']),
          // bool 标志在 bool 层做逻辑与，再转换成一个触发源接 X.__trigger。
          connection('c3', ['trigA', 'trig'], ['logicAnd', 'a']),
          connection('c4', ['trigB', 'trig'], ['logicAnd', 'b']),
          connection('c5', ['logicAnd', 'y'], ['combine', 'u']),
          connection('c6', ['combine', 'trig'], ['X', '__trigger']),
        ],
      ),
    )
    simulation.advance(2)
    expect(outputOf(simulation, 'X')).toBe(0)
    expect(simulation.getFrozenBlockIds()).toContain('X')
    simulation.updateParams('gateB', { value: 1 })
    simulation.advance(2)
    expect(outputOf(simulation, 'X')).toBeCloseTo(2 * DT, 12)
  })
})
