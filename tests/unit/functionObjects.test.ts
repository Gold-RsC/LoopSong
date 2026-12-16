import { describe, expect, it } from 'vitest'
import { compileProject } from '../../src/engine/compile'
import type { Simulation } from '../../src/engine/simulation'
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
            method: 'step',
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
            method: 'step',
            instanceId: 'inst',
          }),
        ],
        [connection('c1', ['x', 'v'], ['call', 'x'])],
        {
          functionInstances: [
            {
              id: 'inst',
              moduleId: 'builtin.module.sliding',
              initArgs: { initial: 10, out_min: -100, out_max: 100 },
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

  it('同一实例的多个方法节点共享 this 状态；不同实例互相隔离', () => {
    const simulation = compile(
      projectWith(
        [
          block('value', 'constant', { value: 7 }),
          block('set', 'functionCall', {
            moduleId: 'builtin.module.pid',
            method: 'setOutput',
            instanceId: 'a',
          }),
          block('getA', 'functionCall', {
            moduleId: 'builtin.module.pid',
            method: 'getOutput',
            instanceId: 'a',
          }),
          block('getB', 'functionCall', {
            moduleId: 'builtin.module.pid',
            method: 'getOutput',
            instanceId: 'b',
          }),
        ],
        [connection('c1', ['value', 'v'], ['set', 'value'])],
        {
          functionInstances: [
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
    expect(outputOf(simulation, 'set')).toBe(7)
    expect(outputOf(simulation, 'getA')).toBe(7)
    expect(outputOf(simulation, 'getB')).toBe(3)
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

  it('正弦分析器对象返回多输出，其中 data_ready 为 trigger 类型', () => {
    const simulation = compile(
      projectWith(
        [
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
        ],
        [connection('c1', ['src', 'y'], ['call', 'sample'])],
      ),
    )
    simulation.advance(TICK_RATE * 2)
    expect(outputOf(simulation, 'call', 0)).toBeCloseTo(10 / Math.SQRT2, 1)
    expect(outputOf(simulation, 'call', 1)).toBeCloseTo(50, 1)
    expect(outputOf(simulation, 'call', 7)).toBe(1)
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
