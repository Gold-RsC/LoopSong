import { describe, expect, it } from 'vitest'
import { compileProject } from '../../src/engine/compile'
import { FunctionModuleHost } from '../../src/engine/functionRuntime'
import { builtinFunctionModules } from '../../src/functions/builtinModules'
import { functionModuleSchema } from '../../src/schema/project'
import type { Project } from '../../src/schema/project'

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
    meta: { name: 'catalog', createdAt: '', updatedAt: '' },
    global: { tickRate: TICK_RATE, mode: 'max' },
    blocks,
    connections,
    components: [],
    functionModules: [],
    functionInstances: [],
    ...extra,
  }
}

function compile(project: Project) {
  const { simulation, issues } = compileProject(project)
  if (!simulation) {
    throw new Error(issues.map((issue) => issue.message).join('; '))
  }
  return simulation
}

function outputOf(simulation: ReturnType<typeof compile>, id: string, index = 0): number {
  const target = simulation.blocks.find((entry) => entry.id === id)
  if (!target) {
    throw new Error(`缺少块 ${id}`)
  }
  return target.outputValues[index]
}

describe('内置函数对象目录', () => {
  it('28 个内置算法与组件库一一对应并通过 schema 与 init 校验', () => {
    expect(builtinFunctionModules).toHaveLength(28)
    const ids = builtinFunctionModules.map((module) => module.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const moduleId of [
      'builtin.module.sogi',
      'builtin.module.soft-start',
      'builtin.module.lpf',
      'builtin.module.notch',
      'builtin.module.sliding',
      'builtin.module.kalman',
      'builtin.module.harmonic',
      'builtin.module.spll',
      'builtin.module.sin-analyzer',
      'builtin.module.power-meter',
      'builtin.module.dc-meter',
      'builtin.module.goertzel',
      'builtin.module.thd',
      'builtin.module.mppt',
      'builtin.module.spwm',
      'builtin.module.p',
      'builtin.module.pi',
      'builtin.module.pd',
      'builtin.module.pid',
      'builtin.module.pr',
      'builtin.module.qpr',
      'builtin.module.protect',
      'builtin.module.cv-cc',
      'builtin.module.droop',
      'builtin.module.half-bridge-buck',
      'builtin.module.half-bridge-boost',
      'builtin.module.four-switch-buck-boost',
      'builtin.module.full-bridge-inverter',
    ]) {
      expect(ids, moduleId).toContain(moduleId)
    }
    for (const module of builtinFunctionModules) {
      expect(functionModuleSchema.safeParse(module).success, module.id).toBe(true)
      expect(module.methods.length, module.id).toBeGreaterThan(0)
      const host = new FunctionModuleHost([], [], TICK_RATE)
      expect(() => host.ensureInstance('key', module.id, 'default'), module.id).not.toThrow()
    }
  })

  it('Kalman 对象模块逐 tick 与一维 Kalman 参考一致', () => {
    const simulation = compile(
      projectWith(
        [
          block('x', 'constant', { value: 2 }),
          block('call', 'functionCall', { moduleId: 'builtin.module.kalman', method: 'update' }),
        ],
        [connection('c1', ['x', 'v'], ['call', 'x'])],
      ),
    )
    let p = 1
    let out = 0
    for (let tick = 0; tick < 200; tick += 1) {
      simulation.advance(1)
      p += 1e-4
      const k = p / (p + 1e-2)
      out += k * (2 - out)
      p = (1 - k) * p
      expect(outputOf(simulation, 'call')).toBeCloseTo(out, 12)
    }
  })

  it('软启动对象模块每次最多移动 step', () => {
    const simulation = compile(
      projectWith(
        [
          block('target', 'constant', { value: 1 }),
          block('call', 'functionCall', {
            moduleId: 'builtin.module.soft-start',
            method: 'update',
          }),
        ],
        [connection('c1', ['target', 'v'], ['call', 'target'])],
        {
          functionInstances: [
            {
              id: 'default',
              moduleId: 'builtin.module.soft-start',
              initArgs: { step: 0.1, start: 0 },
            },
          ],
        },
      ),
    )
    simulation.advance(3)
    expect(outputOf(simulation, 'call')).toBeCloseTo(0.3, 9)
    simulation.advance(20)
    expect(outputOf(simulation, 'call')).toBeCloseTo(1, 9)
  })

  it('DC Meter 对象模块按窗口返回平均值，dataReady() 读取并清除就绪标志', () => {
    const simulation = compile(
      projectWith(
        [
          block('clk', 'triggerClock', { period: 1, offset: 0 }),
          block('sample', 'constant', { value: 3 }),
          block('call', 'functionCall', {
            moduleId: 'builtin.module.dc-meter',
            method: 'update',
          }),
          block('ready', 'functionCall', {
            moduleId: 'builtin.module.dc-meter',
            method: 'dataReady',
          }),
          block('get', 'functionCall', {
            moduleId: 'builtin.module.dc-meter',
            method: 'get',
            outputs: ['average'],
          }),
        ],
        [
          connection('c0', ['clk', 'trig'], ['call', '__trigger']),
          connection('c1', ['sample', 'v'], ['call', 'sample']),
          connection('c2', ['call', '__done'], ['ready', '__trigger']),
          connection('c3', ['ready', '__done'], ['get', '__trigger']),
        ],
        {
          functionInstances: [
            { id: 'default', moduleId: 'builtin.module.dc-meter', initArgs: { window_size: 2 } },
          ],
        },
      ),
    )
    simulation.advance(1)
    expect(outputOf(simulation, 'ready')).toBe(0)
    simulation.advance(1)
    expect(outputOf(simulation, 'call', 0)).toBeCloseTo(3, 9)
    // ready 方法读取并清除就绪标志，随后通用 getter 只能读到普通测量字段。
    expect(outputOf(simulation, 'ready')).toBe(1)
    expect(outputOf(simulation, 'get', 0)).toBeCloseTo(3, 9)
    simulation.advance(1)
    expect(outputOf(simulation, 'ready')).toBe(0)
  })

  it('所有内置函数对象模块都提供特殊 getter 且不再暴露动态 setter', () => {
    const removedSetters = ['setGains', 'setOutput', 'setFrequency', 'getOutput']
    for (const module of builtinFunctionModules) {
      expect(module.getter, module.id).toBeDefined()
      expect(module.getter?.name, module.id).toBe('get')
      const getterFields = module.getter?.fields ?? []
      expect(getterFields.length, module.id).toBeGreaterThan(0)
      expect(
        module.methods.some((method) => removedSetters.includes(method.name)),
        module.id,
      ).toBe(false)
      const host = new FunctionModuleHost([], [], TICK_RATE)
      const entry = host.ensureInstance('getter-key', module.id, 'default')
      expect(typeof entry.instance.get, module.id).toBe('function')
    }
  })

  it('所有内置函数对象模块通过工程校验（getter 元数据与源码匹配）', () => {
    const { issues } = compileProject(
      projectWith([], [], { functionModules: builtinFunctionModules }),
    )
    expect(issues.filter((issue) => issue.severity === 'error')).toEqual([])
  })

  it('SPWM 对象模块 update 只返回占空比，getter 读取本拍相位', () => {
    const simulation = compile(
      projectWith(
        [
          block('clk', 'triggerClock', { period: 1, offset: 0 }),
          block('amp', 'constant', { value: 0.5 }),
          block('freq', 'constant', { value: 50 }),
          block('phase', 'constant', { value: 0 }),
          block('call', 'functionCall', { moduleId: 'builtin.module.spwm', method: 'update' }),
          block('get', 'functionCall', {
            moduleId: 'builtin.module.spwm',
            method: 'get',
            outputs: ['theta'],
          }),
        ],
        [
          connection('c0', ['clk', 'trig'], ['call', '__trigger']),
          connection('c1', ['amp', 'v'], ['call', 'amp']),
          connection('c2', ['freq', 'v'], ['call', 'freq']),
          connection('c3', ['phase', 'v'], ['call', 'phase']),
          connection('c4', ['call', '__done'], ['get', '__trigger']),
        ],
      ),
    )
    simulation.advance(1)
    expect(outputOf(simulation, 'call', 0)).toBeCloseTo(0.5, 9)
    expect(outputOf(simulation, 'call')).toBeCloseTo(0.5, 9)
    expect(outputOf(simulation, 'get', 0)).toBeCloseTo(0, 9)
    simulation.advance(1)
    expect(outputOf(simulation, 'get', 0)).toBeGreaterThan(0)
  })

  it('半桥 Buck 对象模块进入稳态输出', () => {
    const simulation = compile(
      projectWith(
        [
          block('d', 'constant', { value: 0.5 }),
          block('vin', 'constant', { value: 24 }),
          block('call', 'functionCall', {
            moduleId: 'builtin.module.half-bridge-buck',
            method: 'update',
          }),
        ],
        [
          connection('c1', ['d', 'v'], ['call', 'd']),
          connection('c2', ['vin', 'v'], ['call', 'vin']),
        ],
        {
          functionInstances: [
            {
              id: 'default',
              moduleId: 'builtin.module.half-bridge-buck',
              initArgs: { dead_time: 0 },
            },
          ],
        },
      ),
    )
    simulation.advance(TICK_RATE * 0.6)
    expect(outputOf(simulation, 'call', 0)).toBeGreaterThan(11)
    expect(outputOf(simulation, 'call', 0)).toBeLessThan(13)
  })
})
