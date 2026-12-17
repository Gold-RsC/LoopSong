import { compileProject } from '../engine/compile'
import type { Simulation } from '../engine/simulation'
import { findBuiltinFunctionModule } from '../functions/builtinModules'
import type {
  BlockInstance,
  ComponentDefinition,
  Connection,
  FunctionModuleDefinition,
  Project,
} from '../schema/project'

/**
 * 新手教程演示工程与真实引擎快照：
 * - 所有演示工程都用真实的原生元件定义、真实的 compileProject / Simulation 执行；
 * - 节点 id 统一使用 `demo-` 前缀，避免与真实画布节点混用。
 */
export const DEMO_IDS = {
  flag: 'demo-flag',
  trig: 'demo-trig',
  data: 'demo-data',
  a: 'demo-a',
  b: 'demo-b',
  src: 'demo-src',
  gain: 'demo-gain',
  probe: 'demo-probe',
  scope: 'demo-scope',
} as const

function demoBlock(
  id: string,
  type: string,
  name: string,
  params: Record<string, unknown>,
  options: { inputValues?: Record<string, number>; constexpr?: boolean } = {},
): BlockInstance {
  return {
    id,
    type,
    name,
    position: { x: 0, y: 0 },
    params,
    ...(options.inputValues ? { inputValues: options.inputValues } : {}),
    ...(options.constexpr ? { constexpr: true } : {}),
  }
}

function demoLink(id: string, from: [string, string], to: [string, string]): Connection {
  return {
    id,
    from: { blockId: from[0], port: from[1] },
    to: { blockId: to[0], port: to[1] },
  }
}

function makeDemoProject(
  name: string,
  blocks: BlockInstance[],
  connections: Connection[],
): Project {
  return {
    version: 1,
    meta: {
      name,
      createdAt: '2026-12-17T00:00:00.000Z',
      updatedAt: '2026-12-17T00:00:00.000Z',
    },
    global: { tickRate: 20000, mode: 'realtime' },
    blocks,
    connections,
    components: [],
    functionModules: [],
    functionInstances: [],
  }
}

/**
 * 触发传递演示工程（对应实际画布里的真实元件）：
 * 条件（常量）→ 边沿 / 电平触发（电平模式）→ trig 接 A.__trigger；
 * 数据源（常量 2）→ A（增益 K=3）→ B（增益 K=2）；A.__done → B.__trigger。
 */
export function createTriggerDemoProject(
  flagValue = 1,
  options: { connectTrigger?: boolean } = {},
): Project {
  const connectTrigger = options.connectTrigger !== false
  const blocks: BlockInstance[] = [
    demoBlock(DEMO_IDS.flag, 'constant', '条件', { value: flagValue }, { constexpr: true }),
    demoBlock(DEMO_IDS.trig, 'triggerOut', '电平触发', { mode: 'level' }),
    demoBlock(DEMO_IDS.data, 'constant', '数据源', { value: 2 }, { constexpr: true }),
    demoBlock(DEMO_IDS.a, 'gain', 'A', { k: 3 }),
    demoBlock(DEMO_IDS.b, 'gain', 'B', { k: 2 }),
  ]
  const connections: Connection[] = [
    demoLink('demo-c-flag', [DEMO_IDS.flag, 'v'], [DEMO_IDS.trig, 'u']),
    demoLink('demo-c-data', [DEMO_IDS.data, 'v'], [DEMO_IDS.a, 'u']),
    demoLink('demo-c-ab', [DEMO_IDS.a, 'y'], [DEMO_IDS.b, 'u']),
  ]
  if (connectTrigger) {
    connections.push(
      demoLink('demo-c-trig-a', [DEMO_IDS.trig, 'trig'], [DEMO_IDS.a, '__trigger']),
      demoLink('demo-c-done', [DEMO_IDS.a, '__done'], [DEMO_IDS.b, '__trigger']),
    )
  }
  return makeDemoProject('教程演示：触发传递', blocks, connections)
}

/** 连线演示工程：常量 2 → 增益 K=3。 */
export function createConnectDemoProject(): Project {
  return makeDemoProject(
    '教程演示：连线',
    [
      demoBlock(DEMO_IDS.src, 'constant', '常量 1', { value: 2 }, { constexpr: true }),
      demoBlock(DEMO_IDS.gain, 'gain', '增益 1', { k: 3 }),
    ],
    [],
  )
}

/** 属性面板演示：单独一个增益元件（输入设定值与参数由面板状态驱动）。 */
export function createInspectorDemoBlock(
  name: string,
  k: number,
  inputValue: number | undefined,
): BlockInstance {
  return demoBlock(
    DEMO_IDS.gain,
    'gain',
    name,
    { k },
    inputValue === undefined ? {} : { inputValues: { u: inputValue } },
  )
}

/** 运行演示工程：与练习工程相同的参数和连接，仅把 id 换成 demo- 前缀。 */
export function createRunDemoProject(): Project {
  return makeDemoProject(
    '教程演示：信号放大与测量',
    [
      demoBlock(DEMO_IDS.src, 'function', '正弦信号源', {
        waveform: 'sine',
        amplitude: 1,
        frequency: 50,
        phase: 0,
        offset: 0,
      }),
      demoBlock(DEMO_IDS.gain, 'gain', '增益 ×2', { k: 2 }),
      demoBlock(DEMO_IDS.probe, 'probe', '数显笔', { decimals: 3 }),
      demoBlock(DEMO_IDS.scope, 'scope', '示波器', {
        bufferSize: 20000,
        timeWindow: 0.04,
        triggerMode: 'auto',
        triggerEdge: 'rising',
        triggerLevel: 0,
        triggerSource: 'ch1',
        triggerHoldoff: 0,
        triggerPreFraction: 0.3,
      }),
    ],
    [
      demoLink('demo-run-1', [DEMO_IDS.src, 'y'], [DEMO_IDS.gain, 'u']),
      demoLink('demo-run-2', [DEMO_IDS.gain, 'y'], [DEMO_IDS.probe, 'u']),
      demoLink('demo-run-3', [DEMO_IDS.src, 'y'], [DEMO_IDS.scope, 'ch1']),
      demoLink('demo-run-4', [DEMO_IDS.gain, 'y'], [DEMO_IDS.scope, 'ch2']),
    ],
  )
}

export function compileDemoProject(project: Project): {
  simulation: Simulation
  issues: ReturnType<typeof compileProject>['issues']
} {
  const { simulation, issues } = compileProject(project)
  if (!simulation) {
    throw new Error(
      `教程演示工程编译失败：${issues.find((issue) => issue.severity === 'error')?.message ?? '未知错误'}`,
    )
  }
  return { simulation, issues }
}

export interface TriggerDemoSnapshot {
  tick: number
  frozenIds: string[]
  trig: number
  aValue: number
  bValue: number
  aDone: number
  bDone: number
}

export function readTriggerSnapshot(simulation: Simulation): TriggerDemoSnapshot {
  return {
    tick: simulation.tick,
    frozenIds: [...simulation.getFrozenBlockIds()],
    trig: simulation.getOutputValue(DEMO_IDS.trig, 'trig') ?? 0,
    aValue: simulation.getOutputValue(DEMO_IDS.a, 'y') ?? 0,
    bValue: simulation.getOutputValue(DEMO_IDS.b, 'y') ?? 0,
    aDone: simulation.getOutputValue(DEMO_IDS.a, '__done') ?? 0,
    bDone: simulation.getOutputValue(DEMO_IDS.b, '__done') ?? 0,
  }
}

export function createTriggerDemoSimulation(high = true): {
  simulation: Simulation
  snapshot: TriggerDemoSnapshot
} {
  const { simulation } = compileDemoProject(createTriggerDemoProject(high ? 1 : 0))
  simulation.advance(1)
  return { simulation, snapshot: readTriggerSnapshot(simulation) }
}

export type AnatomyMode = 'active' | 'frozen' | 'root'

/**
 * 触发节点三态演示（真实引擎状态）：
 * - active：条件=1，A/B 执行并传递完成；
 * - frozen：先按条件=1 执行一拍，再把条件改 0 走一拍，得到真实“保持上一拍”的数据输出；
 * - root：A 不接 __trigger（连带不再有 __done 与下游触发线），A/B 回到根作用域每 tick 执行。
 */
export function createAnatomyDemoSimulation(mode: AnatomyMode): {
  simulation: Simulation
  project: Project
  snapshot: TriggerDemoSnapshot
} {
  const project = createTriggerDemoProject(1, { connectTrigger: mode !== 'root' })
  const { simulation } = compileDemoProject(project)
  simulation.advance(1)
  if (mode === 'frozen') {
    simulation.updateParams(DEMO_IDS.flag, { value: 0 })
    simulation.advance(1)
  }
  return { simulation, project, snapshot: readTriggerSnapshot(simulation) }
}

/* ── 信号图层 / 输入设定值 / 数据反馈演示 ─────────────── */

export const LAYER_DEMO_IDS = {
  data: 'demo-layer-data',
  compare: 'demo-layer-compare',
  trig: 'demo-layer-trig',
  gain: 'demo-layer-gain',
} as const

/**
 * 信号类型与图层演示（真实的比较 → 边沿/电平触发 → 增益链路）：
 * - 数据线：数值 2 → 比较.a、数值 2 → 增益.u（白色数值）
 * - bool 线：比较.y → 边沿 / 电平触发.u（绿色 bool，由比较输出与端口类型推导）
 * - 触发线：边沿 / 电平触发.trig → 增益.__trigger（洋红触发）
 */
export function createSignalLayersDemoProject(): Project {
  return makeDemoProject(
    '教程演示：三种信号线',
    [
      demoBlock(LAYER_DEMO_IDS.data, 'constant', '数值 2', { value: 2 }, { constexpr: true }),
      demoBlock(
        LAYER_DEMO_IDS.compare,
        'compare',
        '比较',
        { mode: 'gt' },
        {
          inputValues: { b: 1 },
        },
      ),
      demoBlock(LAYER_DEMO_IDS.trig, 'triggerOut', '边沿 / 电平触发', { mode: 'level' }),
      demoBlock(LAYER_DEMO_IDS.gain, 'gain', '增益', { k: 2 }),
    ],
    [
      demoLink('demo-layer-c1', [LAYER_DEMO_IDS.data, 'v'], [LAYER_DEMO_IDS.compare, 'a']),
      demoLink('demo-layer-c2', [LAYER_DEMO_IDS.compare, 'y'], [LAYER_DEMO_IDS.trig, 'u']),
      demoLink('demo-layer-c3', [LAYER_DEMO_IDS.trig, 'trig'], [LAYER_DEMO_IDS.gain, '__trigger']),
      demoLink('demo-layer-c4', [LAYER_DEMO_IDS.data, 'v'], [LAYER_DEMO_IDS.gain, 'u']),
    ],
  )
}

export const INPUT_DEMO_IDS = {
  data: 'demo-input-data',
  gain: 'demo-input-gain',
} as const

/** 输入设定值演示：常量 2 与增益；connected 决定是否接上线（设定值始终保留并接线后停用）。 */
export function createInputSourceDemoProject(connected: boolean): Project {
  return makeDemoProject(
    '教程演示：输入设定值',
    [
      demoBlock(INPUT_DEMO_IDS.data, 'constant', '常量 1', { value: 2 }, { constexpr: true }),
      demoBlock(INPUT_DEMO_IDS.gain, 'gain', '增益 1', { k: 2 }, { inputValues: { u: 2 } }),
    ],
    connected
      ? [demoLink('demo-input-c1', [INPUT_DEMO_IDS.data, 'v'], [INPUT_DEMO_IDS.gain, 'u'])]
      : [],
  )
}

export const FEEDBACK_DEMO_IDS = {
  one: 'demo-fb-one',
  sum: 'demo-fb-sum',
} as const

/**
 * 反馈回边演示：常量 1 → 求和.a；求和.y → 求和.b（数据反馈环）。
 * 引擎会自动把回边 b 延迟一拍，所以每 tick 输出依次为 1、2、3……
 */
export function createFeedbackDemoProject(): Project {
  return makeDemoProject(
    '教程演示：数据反馈回边',
    [
      demoBlock(FEEDBACK_DEMO_IDS.one, 'constant', '常量 1', { value: 1 }, { constexpr: true }),
      demoBlock(FEEDBACK_DEMO_IDS.sum, 'sum', '累加', { signs: [1, 1, 0, 0] }),
    ],
    [
      demoLink('demo-fb-in', [FEEDBACK_DEMO_IDS.one, 'v'], [FEEDBACK_DEMO_IDS.sum, 'a']),
      demoLink('demo-fb-back', [FEEDBACK_DEMO_IDS.sum, 'y'], [FEEDBACK_DEMO_IDS.sum, 'b']),
    ],
  )
}

/* ── 函数对象 / getter 演示 ───────────────────────────── */

export const FUNCTION_DEMO_IDS = {
  clock: 'demo-fn-clock',
  update: 'demo-fn-update',
  getter: 'demo-fn-getter',
} as const

export const PID_MODULE_ID = 'builtin.module.pid'

export function getPidDemoModule(): FunctionModuleDefinition {
  const module = findBuiltinFunctionModule(PID_MODULE_ID)
  if (!module) {
    throw new Error('找不到内置 PID 函数对象模块')
  }
  return module
}

export function createFunctionCallDemoBlock(
  id: string,
  method: string,
  name: string,
  outputs?: string[],
  inputValues?: Record<string, number>,
): BlockInstance {
  return demoBlock(
    id,
    'functionCall',
    name,
    {
      moduleId: PID_MODULE_ID,
      method,
      instanceId: 'default',
      ...(outputs ? { outputs } : {}),
    },
    inputValues ? { inputValues } : {},
  )
}

/** getter 演示工程：周期触发 → update → update.__done → getter；共享同一 default 实例。 */
export function createGetterDemoProject(outputs: string[]): Project {
  const module = getPidDemoModule()
  const project = makeDemoProject(
    '教程演示：函数对象与 getter',
    [
      demoBlock(FUNCTION_DEMO_IDS.clock, 'triggerClock', '周期触发', { period: 1, offset: 0 }),
      createFunctionCallDemoBlock(
        FUNCTION_DEMO_IDS.update,
        'update',
        `${module.name} · 更新`,
        undefined,
        { now: 1, target: 2 },
      ),
      createFunctionCallDemoBlock(
        FUNCTION_DEMO_IDS.getter,
        'get',
        `${module.name} · 读取状态`,
        outputs,
      ),
    ],
    [
      demoLink(
        'demo-fn-c1',
        [FUNCTION_DEMO_IDS.clock, 'trig'],
        [FUNCTION_DEMO_IDS.update, '__trigger'],
      ),
      demoLink(
        'demo-fn-c2',
        [FUNCTION_DEMO_IDS.update, '__done'],
        [FUNCTION_DEMO_IDS.getter, '__trigger'],
      ),
    ],
  )
  project.functionModules = [structuredClone(module)]
  return project
}

/* ── 组件与复用演示 ───────────────────────────────────── */

export const COMPONENT_DEMO_ID = 'demo-component'

export function createComponentDemoDefinition(): ComponentDefinition {
  return {
    id: COMPONENT_DEMO_ID,
    name: '组件 2',
    description: '由选区创建的组件',
    libraryId: 'local',
    libraryName: '本地组件',
    inputs: [{ id: 'in1', label: '增益 1.u' }],
    outputs: [{ id: 'out1', label: '饱和 1.y' }],
    params: [],
    blocks: [
      demoBlock('demo-cedit-in', 'componentInput', '输入 增益 1.u', { portId: 'in1' }),
      demoBlock('demo-cedit-gain', 'gain', '增益 1', { k: 2 }),
      demoBlock('demo-cedit-sat', 'saturation', '饱和 1', { min: -5, max: 5 }),
      demoBlock('demo-cedit-out', 'componentOutput', '输出 饱和 1.y', { portId: 'out1' }),
    ],
    connections: [
      demoLink('demo-cedit-c1', ['demo-cedit-in', 'y'], ['demo-cedit-gain', 'u']),
      demoLink('demo-cedit-c2', ['demo-cedit-gain', 'y'], ['demo-cedit-sat', 'u']),
      demoLink('demo-cedit-c3', ['demo-cedit-sat', 'y'], ['demo-cedit-out', 'u']),
    ],
  }
}

export function createComponentDemoInstance(component: ComponentDefinition): BlockInstance {
  return demoBlock('demo-component-instance', 'component', component.name, {
    componentId: component.id,
  })
}

export const COMPONENT_SCOPE_DEMO_IDS = {
  flag: 'demo-cscope-flag',
  trig: 'demo-cscope-trig',
  data: 'demo-cscope-data',
  comp: 'demo-cscope-comp',
  componentId: 'demo-scope-component',
} as const

export function createComponentScopeDemoProject(flagValue = 1, connectTrigger = true): Project {
  const component: ComponentDefinition = {
    id: COMPONENT_SCOPE_DEMO_IDS.componentId,
    name: '放大组件',
    description: '组件内部：输入接口 → 增益 ×2 → 输出接口',
    libraryId: 'local',
    libraryName: '本地组件',
    inputs: [{ id: 'u', label: 'u' }],
    outputs: [{ id: 'y', label: 'y' }],
    params: [],
    blocks: [
      demoBlock('demo-cscope-in', 'componentInput', '输入 u', { portId: 'u' }),
      demoBlock('demo-cscope-gain', 'gain', '增益 ×2', { k: 2 }),
      demoBlock('demo-cscope-out', 'componentOutput', '输出 y', { portId: 'y' }),
    ],
    connections: [
      demoLink('demo-cscope-ic1', ['demo-cscope-in', 'y'], ['demo-cscope-gain', 'u']),
      demoLink('demo-cscope-ic2', ['demo-cscope-gain', 'y'], ['demo-cscope-out', 'u']),
    ],
  }
  return {
    ...makeDemoProject(
      '教程演示：组件作用域',
      [
        demoBlock(
          COMPONENT_SCOPE_DEMO_IDS.flag,
          'constant',
          '条件',
          { value: flagValue },
          { constexpr: true },
        ),
        demoBlock(COMPONENT_SCOPE_DEMO_IDS.trig, 'triggerOut', '电平触发', { mode: 'level' }),
        demoBlock(
          COMPONENT_SCOPE_DEMO_IDS.data,
          'constant',
          '数值 2',
          { value: 2 },
          { constexpr: true },
        ),
        demoBlock(COMPONENT_SCOPE_DEMO_IDS.comp, 'component', '放大组件', {
          componentId: COMPONENT_SCOPE_DEMO_IDS.componentId,
        }),
      ],
      [
        demoLink(
          'demo-cscope-c1',
          [COMPONENT_SCOPE_DEMO_IDS.flag, 'v'],
          [COMPONENT_SCOPE_DEMO_IDS.trig, 'u'],
        ),
        demoLink(
          'demo-cscope-c2',
          [COMPONENT_SCOPE_DEMO_IDS.data, 'v'],
          [COMPONENT_SCOPE_DEMO_IDS.comp, 'u'],
        ),
        ...(connectTrigger
          ? [
              demoLink(
                'demo-cscope-c3',
                [COMPONENT_SCOPE_DEMO_IDS.trig, 'trig'],
                [COMPONENT_SCOPE_DEMO_IDS.comp, '__trigger'],
              ),
            ]
          : []),
      ],
    ),
    components: [component],
  }
}
