import { findBuiltinFunctionModule } from '../functions/builtinModules'
import type {
  BlockInstance,
  ComponentDefinition,
  Connection,
  FunctionModuleDefinition,
  Project,
} from '../schema/project'

export type TutorialLessonId = 'trigger' | 'signals' | 'feedback' | 'getter' | 'component' | 'order'

export const TUTORIAL_LESSON_LABELS: Record<TutorialLessonId, string> = {
  trigger: '触发传递与冻结',
  signals: '三种信号线',
  feedback: '数据反馈回边',
  getter: '函数对象与 getter',
  component: '组件与嵌套',
  order: '执行顺序与顺序层',
}

function block(
  id: string,
  type: string,
  name: string,
  x: number,
  y: number,
  params: Record<string, unknown>,
  options: { inputValues?: Record<string, number>; constexpr?: boolean } = {},
): BlockInstance {
  return {
    id,
    type,
    name,
    position: { x, y },
    params,
    ...(options.inputValues ? { inputValues: options.inputValues } : {}),
    ...(options.constexpr ? { constexpr: true } : {}),
  }
}

function link(id: string, from: [string, string], to: [string, string]): Connection {
  return {
    id,
    from: { blockId: from[0], port: from[1] },
    to: { blockId: to[0], port: to[1] },
  }
}

function makeProject(
  name: string,
  blocks: BlockInstance[],
  connections: Connection[],
  extra: Partial<Project> = {},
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
    ...extra,
  }
}

function triggerLesson(): Project {
  return makeProject(
    '教程演示：触发传递与跳过',
    [
      block('condition', 'constant', '条件', 60, 140, { value: 1 }, { constexpr: true }),
      block('trigger', 'triggerOut', '电平触发', 300, 140, { mode: 'level' }),
      block('source', 'constant', '常量 1', 60, 360, { value: 1 }, { constexpr: true }),
      block('a', 'accumulator', '累加 A', 560, 80, { initial: 0 }),
      block('b', 'accumulator', '累加 B', 820, 240, { initial: 0 }),
    ],
    [
      link('c1', ['condition', 'v'], ['trigger', 'u']),
      link('c2', ['source', 'v'], ['a', 'x']),
      link('c3', ['trigger', 'trig'], ['a', '__trigger']),
      link('c4', ['a', 'y'], ['b', 'x']),
      link('c5', ['a', '__done'], ['b', '__trigger']),
    ],
  )
}

function signalsLesson(): Project {
  return makeProject(
    '教程演示：三种信号线',
    [
      block('data', 'constant', '数值 2', 60, 160, { value: 2 }, { constexpr: true }),
      block('compare', 'compare', '比较', 300, 140, { mode: 'gt' }, { inputValues: { b: 1 } }),
      block('trigger', 'triggerOut', '边沿 / 电平触发', 560, 140, { mode: 'level' }),
      block('gain', 'gain', '增益', 820, 160, { k: 2 }),
    ],
    [
      link('c1', ['data', 'v'], ['compare', 'a']),
      link('c2', ['compare', 'y'], ['trigger', 'u']),
      link('c3', ['trigger', 'trig'], ['gain', '__trigger']),
      link('c4', ['data', 'v'], ['gain', 'u']),
    ],
  )
}

function feedbackLesson(): Project {
  return makeProject(
    '教程演示：数据反馈回边',
    [
      block('one', 'constant', '常量 1', 60, 180, { value: 1 }, { constexpr: true }),
      block('sum', 'sum', '累加', 340, 140, { signs: [1, 1, 0, 0] }),
      block('probe', 'probe', '数显笔', 640, 180, { decimals: 3 }),
    ],
    [
      link('c1', ['one', 'v'], ['sum', 'a']),
      link('c2', ['sum', 'y'], ['sum', 'b']),
      link('c3', ['sum', 'y'], ['probe', 'u']),
    ],
  )
}

function getterLesson(): Project {
  const module: FunctionModuleDefinition | undefined =
    findBuiltinFunctionModule('builtin.module.pid')
  if (!module) {
    throw new Error('找不到内置 PID 函数对象模块')
  }
  const cloned = structuredClone(module)
  return makeProject(
    '教程演示：函数对象与 getter',
    [
      block('clock', 'triggerClock', '周期触发', 60, 180, { period: 1, offset: 0 }),
      block(
        'update',
        'functionCall',
        `${cloned.name} · 更新`,
        300,
        120,
        { moduleId: cloned.id, method: 'update', instanceId: 'default' },
        { inputValues: { now: 1, target: 2 } },
      ),
      block('getter', 'functionCall', `${cloned.name} · 读取状态`, 600, 140, {
        moduleId: cloned.id,
        method: cloned.getter?.name ?? 'get',
        instanceId: 'default',
        outputs: ['output', 'previousError'],
      }),
    ],
    [
      link('c1', ['clock', 'trig'], ['update', '__trigger']),
      link('c2', ['update', '__done'], ['getter', '__trigger']),
    ],
    { functionModules: [cloned] },
  )
}

function componentLesson(): Project {
  const component: ComponentDefinition = {
    id: 'tutorial-amp-component',
    name: '放大组件',
    description: '输入 u → 增益 ×2 → 输出 y',
    libraryId: 'local',
    libraryName: '本地组件',
    inputs: [{ id: 'u', label: 'u' }],
    outputs: [{ id: 'y', label: 'y' }],
    params: [],
    blocks: [
      block('inner-in', 'componentInput', '输入 u', 80, 140, { portId: 'u' }),
      block('inner-gain', 'gain', '增益 ×2', 360, 140, { k: 2 }),
      block('inner-out', 'componentOutput', '输出 y', 640, 140, { portId: 'y' }),
    ],
    connections: [
      link('ic1', ['inner-in', 'y'], ['inner-gain', 'u']),
      link('ic2', ['inner-gain', 'y'], ['inner-out', 'u']),
    ],
  }
  return makeProject(
    '教程演示：组件与嵌套',
    [
      block('data', 'constant', '数值 2', 60, 160, { value: 2 }, { constexpr: true }),
      block('comp', 'component', '放大组件', 320, 140, { componentId: component.id }),
      block('probe', 'probe', '数显笔', 620, 160, { decimals: 3 }),
    ],
    [link('c1', ['data', 'v'], ['comp', 'u']), link('c2', ['comp', 'y'], ['probe', 'u'])],
    { components: [component] },
  )
}

function orderLesson(): Project {
  const module: FunctionModuleDefinition = {
    id: 'tutorial.counter',
    name: '共享计数器',
    description: 'bump 累加内部计数，peek 读取当前计数；同实例共享状态',
    libraryId: 'local',
    libraryName: '本地函数',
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
        label: '累加',
        inputs: [],
        outputs: [{ id: 'y', label: 'y', kind: 'number' }],
      },
      {
        name: 'peek',
        label: '读取',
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
  return makeProject(
    '教程演示：执行顺序与顺序层',
    [
      block('bump', 'functionCall', '累加 · bump', 280, 100, {
        moduleId: module.id,
        method: 'bump',
        instanceId: 'shared',
      }),
      block('peek', 'functionCall', '读取 · peek', 280, 280, {
        moduleId: module.id,
        method: 'peek',
        instanceId: 'shared',
      }),
      block('probe', 'probe', 'peek 读数', 620, 200, { decimals: 0 }),
    ],
    [link('c_peek_probe', ['peek', 'y'], ['probe', 'u'])],
    { functionModules: [module] },
  )
}

export function createTutorialLessonProject(lessonId: TutorialLessonId): Project {
  switch (lessonId) {
    case 'trigger':
      return triggerLesson()
    case 'signals':
      return signalsLesson()
    case 'feedback':
      return feedbackLesson()
    case 'getter':
      return getterLesson()
    case 'component':
      return componentLesson()
    case 'order':
      return orderLesson()
  }
}
