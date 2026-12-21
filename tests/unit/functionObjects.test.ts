import { describe, expect, it } from 'vitest'
import { compileProject } from '../../src/engine/compile'
import type { Simulation } from '../../src/engine/simulation'
import { builtinFunctionModules } from '../../src/functions/builtinModules'
import { decodeProject, encodeProject } from '../../src/schema/project'
import { validateProject } from '../../src/schema/validate'
import type { Project, FunctionModuleDefinition } from '../../src/schema/project'

const TICK_RATE = 20000

function block(
  id: string,
  type: string,
  params: Record<string, unknown> = {},
  inputValues?: Record<string, number>,
) {
  return {
    id,
    type,
    name: id,
    position: { x: 0, y: 0 },
    params,
    ...(inputValues ? { inputValues } : {}),
  }
}

function connection(id: string, from: [string, string], to: [string, string]) {
  return { id, from: { blockId: from[0], port: from[1] }, to: { blockId: to[0], port: to[1] } }
}

function projectWith(
  blocks: Project['blocks'],
  connections: Project['connections'],
  extra: Partial<Project> = {},
): Project {
  return {
    version: 1,
    meta: { name: 'function-objects', createdAt: '', updatedAt: '' },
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

function outputOf(simulation: Simulation, id: string, index = 0): number {
  const target = simulation.blocks.find((entry) => entry.id === id)
  if (!target) {
    throw new Error(`缺少块 ${id}`)
  }
  return target.outputValues[index]
}

describe('面向对象函数对象模块', () => {
  it('对象实例创建时自动调用 init，方法返回值映射到输出', () => {
    const simulation = compile(
      projectWith(
        [
          block('x', 'constant', { value: 5 }),
          block('call', 'functionCall', {
            moduleId: 'builtin.module.sliding',
            method: 'update',
            instanceId: 'default',
          }),
        ],
        [connection('c1', ['x', 'v'], ['call', 'x'])],
      ),
    )
    simulation.advance(1)
    expect(outputOf(simulation, 'call')).toBeCloseTo(1, 9)
    simulation.advance(4)
    expect(outputOf(simulation, 'call')).toBeCloseTo(5, 9)
  })

  it('init 参数来自实例配置，创建对象时自动执行一次', () => {
    const simulation = compile(
      projectWith(
        [
          block('x', 'constant', { value: 5 }),
          block('call', 'functionCall', {
            moduleId: 'builtin.module.sliding',
            method: 'update',
            instanceId: 'inst',
          }),
        ],
        [connection('c1', ['x', 'v'], ['call', 'x'])],
        {
          functionInstances: [
            {
              id: 'inst',
              moduleId: 'builtin.module.sliding',
              initArgs: { initial_value: 10, out_min: -100, out_max: 100 },
            },
          ],
        },
      ),
    )
    simulation.advance(1)
    expect(outputOf(simulation, 'call')).toBeCloseTo(9, 9)
    simulation.reset()
    simulation.advance(1)
    expect(outputOf(simulation, 'call')).toBeCloseTo(9, 9)
  })

  it('触发线为高时每 tick 调用方法，为低时冻结实例状态与输出', () => {
    const simulation = compile(
      projectWith(
        [
          block('now', 'constant', { value: 0 }),
          block('target', 'constant', { value: 1 }),
          block('gate', 'constant', { value: 0 }),
          block('gate-trig', 'triggerOut', { mode: 'level' }),
          block('call', 'functionCall', {
            moduleId: 'builtin.module.pid',
            method: 'update',
            instanceId: 'default',
          }),
        ],
        [
          connection('c1', ['now', 'v'], ['call', 'now']),
          connection('c2', ['target', 'v'], ['call', 'target']),
          connection('c3', ['gate', 'v'], ['gate-trig', 'u']),
          connection('c4', ['gate-trig', 'trig'], ['call', '__trigger']),
        ],
        {
          functionInstances: [
            {
              id: 'default',
              moduleId: 'builtin.module.pid',
              initArgs: {
                kp: 0,
                ki: 1,
                out_min: -100,
                out_max: 100,
                initial_output: 0,
              },
            },
          ],
        },
      ),
    )
    simulation.advance(3)
    expect(outputOf(simulation, 'call')).toBe(0)
    simulation.updateParams('gate', { value: 1 })
    simulation.advance(4)
    expect(outputOf(simulation, 'call')).toBeCloseTo(4, 9)
    simulation.updateParams('gate', { value: 0 })
    simulation.advance(3)
    expect(outputOf(simulation, 'call')).toBeCloseTo(4, 9)
    simulation.updateParams('gate', { value: 1 })
    simulation.advance(2)
    expect(outputOf(simulation, 'call')).toBeCloseTo(6, 9)
  })

  it('启动触发只调用一个 tick；周期触发按周期调用', () => {
    const startSim = compile(
      projectWith(
        [
          block('start', 'triggerStart'),
          block('now', 'constant', { value: 0 }),
          block('target', 'constant', { value: 1 }),
          block('call', 'functionCall', {
            moduleId: 'builtin.module.pid',
            method: 'update',
          }),
        ],
        [
          connection('c1', ['now', 'v'], ['call', 'now']),
          connection('c2', ['target', 'v'], ['call', 'target']),
          connection('c3', ['start', 'trig'], ['call', '__trigger']),
        ],
        {
          functionInstances: [
            {
              id: 'default',
              moduleId: 'builtin.module.pid',
              initArgs: { kp: 0, ki: 1, out_min: -100, out_max: 100, initial_output: 0 },
            },
          ],
        },
      ),
    )
    startSim.advance(1)
    expect(outputOf(startSim, 'call')).toBeCloseTo(1, 9)
    startSim.advance(10)
    expect(outputOf(startSim, 'call')).toBeCloseTo(1, 9)

    const clockSim = compile(
      projectWith(
        [
          block('clk', 'triggerClock', { period: 3, offset: 1 }),
          block('now', 'constant', { value: 0 }),
          block('target', 'constant', { value: 1 }),
          block('call', 'functionCall', { moduleId: 'builtin.module.pid', method: 'update' }),
        ],
        [
          connection('c1', ['now', 'v'], ['call', 'now']),
          connection('c2', ['target', 'v'], ['call', 'target']),
          connection('c3', ['clk', 'trig'], ['call', '__trigger']),
        ],
        {
          functionInstances: [
            {
              id: 'default',
              moduleId: 'builtin.module.pid',
              initArgs: { kp: 0, ki: 1, out_min: -100, out_max: 100, initial_output: 0 },
            },
          ],
        },
      ),
    )
    const values: number[] = []
    for (let tick = 0; tick < 8; tick += 1) {
      clockSim.advance(1)
      values.push(outputOf(clockSim, 'call'))
    }
    expect(values).toEqual([0, 1, 1, 1, 2, 2, 2, 3])
  })

  it('同一实例的多个调用节点共享 this 状态；不同实例互相隔离，getter 只读快照共享实例', () => {
    const simulation = compile(
      projectWith(
        [
          block('clk', 'triggerClock', { period: 1, offset: 0 }),
          block('now', 'constant', { value: 0 }),
          block('target', 'constant', { value: 1 }),
          block('updateA', 'functionCall', {
            moduleId: 'builtin.module.pid',
            method: 'update',
            instanceId: 'a',
          }),
          block('getA', 'functionCall', {
            moduleId: 'builtin.module.pid',
            method: 'get',
            instanceId: 'a',
            outputs: ['out', 'previousError'],
          }),
          block('getB', 'functionCall', {
            moduleId: 'builtin.module.pid',
            method: 'get',
            instanceId: 'b',
            outputs: ['out'],
          }),
        ],
        [
          connection('c0', ['clk', 'trig'], ['updateA', '__trigger']),
          connection('c1', ['now', 'v'], ['updateA', 'now']),
          connection('c2', ['target', 'v'], ['updateA', 'target']),
          connection('c3', ['updateA', '__done'], ['getA', '__trigger']),
        ],
        {
          functionInstances: [
            {
              id: 'a',
              moduleId: 'builtin.module.pid',
              initArgs: { kp: 0, ki: 1, out_min: -100, out_max: 100, initial_output: 0 },
            },
            {
              id: 'b',
              moduleId: 'builtin.module.pid',
              initArgs: { kp: 1, ki: 0, out_min: -10, out_max: 10, initial_output: 3 },
            },
          ],
        },
      ),
    )
    simulation.advance(2)
    expect(outputOf(simulation, 'updateA')).toBe(2)
    // getA 与 updateA 同实例、经 updateA.__done 同 tick 更新后读取；仅映射选中字段。
    expect(outputOf(simulation, 'getA', 0)).toBe(2)
    expect(outputOf(simulation, 'getA', 1)).toBeCloseTo(1, 9)
    expect(outputOf(simulation, 'getB')).toBe(3)
  })

  it('getter 字段缺失 / 返回 undefined 时输出 0，且工程 JSON 保留节点字段选择', () => {
    const sparseGetter: FunctionModuleDefinition = {
      id: 'module.sparse',
      name: '稀疏快照',
      description: '',
      source: `function init() {}
function touch() { return 1 }
function get() { return { present: 7 } }
module.exports = { init, touch, get }`,
      params: [],
      methods: [
        {
          name: 'touch',
          label: 'touch',
          inputs: [],
          outputs: [{ id: 'y', label: 'y', kind: 'number' }],
        },
      ],
      getter: {
        name: 'get',
        label: '读取状态',
        fields: [
          { id: 'present', label: 'present', kind: 'number' },
          { id: 'missing', label: 'missing', kind: 'number' },
        ],
      },
    }
    const project = projectWith(
      [
        block('get', 'functionCall', {
          moduleId: 'module.sparse',
          method: 'get',
          instanceId: 'default',
          outputs: ['present', 'missing'],
        }),
      ],
      [],
      { functionModules: [sparseGetter] },
    )
    const simulation = compile(project)
    simulation.advance(2)
    expect(outputOf(simulation, 'get', 0)).toBe(7)
    expect(outputOf(simulation, 'get', 1)).toBe(0)
    project.meta = {
      name: 'getter-json',
      createdAt: '2026-12-17T00:00:00.000Z',
      updatedAt: '2026-12-17T00:00:00.000Z',
    }
    const encoded = encodeProject(project)
    const decoded = decodeProject(encoded)
    const saved = decoded.blocks.find((entry) => entry.id === 'get')
    expect(saved?.params.outputs).toEqual(['present', 'missing'])
  })

  it('移除的动态 setter 在校验阶段明确报错，初始化参数仅在实例配置中生效', () => {
    const { simulation, issues } = compileProject(
      projectWith(
        [
          block('call', 'functionCall', {
            moduleId: 'builtin.module.pid',
            method: 'setGains',
            instanceId: 'default',
          }),
        ],
        [],
      ),
    )
    expect(simulation).toBeNull()
    expect(issues.some((issue) => issue.message.includes('setGains'))).toBe(true)
  })

  it('特殊 getter 只生成选中字段的输出端口，并支持 bool / trigger 字段语义', () => {
    const { simulation, issues } = compileProject(
      projectWith(
        [
          block('clk', 'triggerClock', { period: 1, offset: 0 }),
          block('src', 'function', {
            waveform: 'sine',
            amplitude: 10,
            frequency: 50,
            phase: 0,
            offset: 0,
          }),
          block('update', 'functionCall', {
            moduleId: 'builtin.module.sin-analyzer',
            method: 'update',
          }),
          block('get', 'functionCall', {
            moduleId: 'builtin.module.sin-analyzer',
            method: 'get',
            outputs: ['locked', 'rms'],
          }),
        ],
        [
          connection('c0', ['clk', 'trig'], ['update', '__trigger']),
          connection('c1', ['src', 'y'], ['update', 'sample']),
          connection('c2', ['update', '__done'], ['get', '__trigger']),
        ],
      ),
    )
    expect(issues.filter((issue) => issue.severity === 'error')).toEqual([])
    expect(simulation).not.toBeNull()
    const getBlock = simulation?.blocks.find((entry) => entry.id === 'get')
    expect(getBlock?.outputPortIds).toEqual(['rms', 'locked', '__done'])
    simulation?.advance(TICK_RATE * 2)
    expect(outputOf(simulation!, 'get', 0)).toBeCloseTo(10 / Math.SQRT2, 1)
    expect(outputOf(simulation!, 'get', 1)).toBe(1)
  })

  it('方法内递归调用按普通 JS 语义在同一 tick 完成', () => {
    const factorial: FunctionModuleDefinition = {
      id: 'module.factorial',
      name: '阶乘',
      description: '',
      source: `function init() { this.calls = 0 }
function fact(n) {
  this.calls += 1
  return n <= 1 ? 1 : n * fact(n - 1)
}
module.exports = { init, fact }`,
      params: [],
      methods: [
        {
          name: 'fact',
          inputs: [{ id: 'n', label: 'n' }],
          outputs: [{ id: 'y', label: 'y', kind: 'number' }],
        },
      ],
    }
    const simulation = compile(
      projectWith(
        [
          block('n', 'constant', { value: 5 }),
          block('call', 'functionCall', { moduleId: 'module.factorial', method: 'fact' }),
        ],
        [connection('c1', ['n', 'v'], ['call', 'n'])],
        { functionModules: [factorial] },
      ),
    )
    simulation.advance(1)
    expect(outputOf(simulation, 'call')).toBe(120)
  })

  it('正弦分析器 update 无输出，dataReady() 触发 getter 按模板读取测量值', () => {
    const simulation = compile(
      projectWith(
        [
          block('clk', 'triggerClock', { period: 1, offset: 0 }),
          block('src', 'function', {
            waveform: 'sine',
            amplitude: 10,
            frequency: 50,
            phase: 0,
            offset: 0,
          }),
          block('call', 'functionCall', {
            moduleId: 'builtin.module.sin-analyzer',
            method: 'update',
          }),
          block('ready', 'functionCall', {
            moduleId: 'builtin.module.sin-analyzer',
            method: 'dataReady',
          }),
          block('get', 'functionCall', {
            moduleId: 'builtin.module.sin-analyzer',
            method: 'get',
            outputs: ['rms', 'locked'],
          }),
        ],
        [
          connection('c0', ['clk', 'trig'], ['call', '__trigger']),
          connection('c1', ['src', 'y'], ['call', 'sample']),
          connection('c2', ['call', '__done'], ['ready', '__trigger']),
          connection('c3', ['ready', 'data_ready'], ['get', '__trigger']),
        ],
      ),
    )
    const updateBlock = simulation.blocks.find((entry) => entry.id === 'call')
    const readyBlock = simulation.blocks.find((entry) => entry.id === 'ready')
    const getBlock = simulation.blocks.find((entry) => entry.id === 'get')
    expect(
      builtinFunctionModules.some((module) =>
        (module.getter?.fields ?? []).some((field) => field.id === 'data_ready'),
      ),
    ).toBe(false)
    expect(updateBlock?.outputPortIds).toEqual(['__done'])
    expect(readyBlock?.outputPortIds).toEqual(['data_ready', '__done'])
    expect(getBlock?.outputPortIds).toEqual(['rms', 'locked', '__done'])
    let readyPulses = 0
    let previousRms = 0
    let previousLocked = 0
    for (let tick = 0; tick < TICK_RATE * 2; tick += 1) {
      simulation.advance(1)
      const ready = outputOf(simulation, 'ready')
      const rms = outputOf(simulation, 'get', 0)
      const locked = outputOf(simulation, 'get', 1)
      if (ready === 1) {
        readyPulses += 1
        expect(rms).toBeGreaterThan(0)
        expect(locked).toBe(1)
      } else {
        // 未触发时 getter 冻结，保持上一次 data_ready 时读取的结果。
        expect(rms).toBeCloseTo(previousRms, 12)
        expect(locked).toBe(previousLocked)
      }
      previousRms = rms
      previousLocked = locked
    }
    expect(readyPulses).toBeGreaterThanOrEqual(3)
    expect(previousRms).toBeCloseTo(10 / Math.SQRT2, 1)
    expect(previousLocked).toBe(1)
  })

  it('通用 getter 不允许声明或读取 data_ready 字段', () => {
    const module: FunctionModuleDefinition = {
      id: 'module.ready-getter',
      name: '带就绪标志的函数对象',
      description: '',
      source: `function init() { this.flag = 0 }
function dataReady() { if (this.flag) { this.flag = 0; return 1 } return 0 }
function get() { return { output: 1, data_ready: this.flag } }
module.exports = { init, dataReady, get }`,
      params: [],
      methods: [
        {
          name: 'dataReady',
          label: '数据就绪',
          inputs: [],
          outputs: [{ id: 'data_ready', label: 'data_ready', kind: 'trigger' }],
        },
      ],
      getter: {
        name: 'get',
        label: '读取状态',
        fields: [
          { id: 'output', label: '输出', kind: 'number' },
          { id: 'data_ready', label: '就绪标志', kind: 'trigger' },
        ],
      },
    }
    const issues = validateProject(projectWith([], [], { functionModules: [module] }))
    expect(
      issues.some((issue) => issue.severity === 'error' && issue.message.includes('data_ready')),
    ).toBe(true)
  })
})

describe('触发冻结状态上报', () => {
  it('触发为低时不执行且不读取输入，冻结块 id 被上报；恢复高电平后可继续执行', () => {
    const simulation = compile(
      projectWith(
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
      ),
    )
    simulation.advance(1)
    expect([...simulation.getFrozenBlockIds()]).toContain('gain')
    expect(outputOf(simulation, 'gain')).toBe(0)
    simulation.updateParams('src', { value: 5 })
    simulation.updateParams('gate', { value: 1 })
    simulation.advance(1)
    expect(simulation.getFrozenBlockIds()).toHaveLength(0)
    expect(outputOf(simulation, 'gain')).toBe(10)
  })
})
