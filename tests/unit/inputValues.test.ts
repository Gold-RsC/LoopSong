import { describe, expect, it } from 'vitest'
import { hydrateBuiltinProject } from '../../src/components/hydrate'
import { inferSignalTypes } from '../../src/components/signalTypes'
import { compileProject } from '../../src/engine/compile'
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
  inputValues?: Record<string, number>,
): BlockInstance {
  return {
    id,
    type,
    name: id,
    position: { x: 0, y: 0 },
    params,
    trigger: { period: 1, offset: 0, priority: 0 },
    ...(inputValues ? { inputValues } : {}),
  }
}

function connection(id: string, from: [string, string], to: [string, string]): Connection {
  return { id, from: { blockId: from[0], port: from[1] }, to: { blockId: to[0], port: to[1] } }
}

function projectWith(
  blocks: BlockInstance[],
  connections: Connection[],
  components: ComponentDefinition[] = [],
): Project {
  return {
    version: 1,
    meta: { name: 'input-values', createdAt: '', updatedAt: '' },
    global: { tickRate: 20000, mode: 'max' },
    blocks,
    connections,
    components,
  }
}

function compileOrThrow(project: Project) {
  const { simulation, issues } = compileProject(project)
  if (!simulation) {
    throw new Error(issues.map((issue) => issue.message).join('; '))
  }
  return simulation
}

describe('输入端口直接设定常数', () => {
  it('未连接输入可直接设定常数，sum 不再需要常数块', () => {
    const project = projectWith([block('sum', 'sum', { signs: [1, 1, 0, 0] }, { a: 2, b: 3 })], [])
    const simulation = compileOrThrow(project)
    simulation.advance(1)
    expect(simulation.blocks[0].outputValues[0]).toBeCloseTo(5)
  })

  it('未连接输入设定值可满足必需输入校验', () => {
    const project = projectWith([block('gain', 'gain', { k: 3 }, { u: 2 })], [])
    expect(validateProject(project).filter((issue) => issue.severity === 'error')).toEqual([])
    const simulation = compileOrThrow(project)
    simulation.advance(1)
    expect(simulation.blocks[0].outputValues[0]).toBeCloseTo(6)
  })

  it('既未连接也未设定值的必需输入提示用户二选一', () => {
    const issues = validateProject(projectWith([block('gain', 'gain', { k: 3 })], []))
    const error = issues.find(
      (issue) => issue.severity === 'error' && issue.message.includes('必需输入 u 未连接'),
    )
    expect(error?.message).toContain('设定值')
  })

  it('端口接线后设定值自动停用，始终使用输入信号', () => {
    const project = projectWith(
      [
        block('src', 'variable', { initial: 5, writable: false }),
        block('sum', 'sum', { signs: [1, 1, 0, 0] }, { a: 100, b: 1 }),
      ],
      [connection('c1', ['src', 'v'], ['sum', 'a'])],
    )
    const simulation = compileOrThrow(project)
    simulation.advance(1)
    expect(simulation.blocks[1].outputValues[0]).toBeCloseTo(6)
    simulation.updateInputValues('sum', { a: 200, b: 4 })
    simulation.advance(1)
    expect(simulation.blocks[1].outputValues[0]).toBeCloseTo(9)
  })

  it('运行中可更新未连接输入的设定值', () => {
    const project = projectWith([block('sum', 'sum', { signs: [1, 1, 0, 0] }, { a: 2, b: 3 })], [])
    const simulation = compileOrThrow(project)
    simulation.advance(1)
    expect(simulation.blocks[0].outputValues[0]).toBeCloseTo(5)
    simulation.updateInputValues('sum', { a: 10, b: 3 })
    simulation.advance(1)
    expect(simulation.blocks[0].outputValues[0]).toBeCloseTo(13)
    simulation.updateInputValues('sum', { a: 10 })
    simulation.advance(1)
    expect(simulation.blocks[0].outputValues[0]).toBeCloseTo(10)
  })

  it('函数发生器与饱和限幅的端口也统一使用输入设定值', () => {
    const fn = compileOrThrow(
      projectWith([block('fn', 'function', { waveform: 'dc', amplitude: 2, offset: 0 })], []),
    )
    fn.advance(1)
    expect(fn.blocks[0].outputValues[0]).toBeCloseTo(2)

    const fnOverride = compileOrThrow(
      projectWith(
        [block('fn', 'function', { waveform: 'dc', amplitude: 2, offset: 0 }, { amplitude: 4 })],
        [],
      ),
    )
    fnOverride.advance(1)
    expect(fnOverride.blocks[0].outputValues[0]).toBeCloseTo(4)

    const fnWired = compileOrThrow(
      projectWith(
        [
          block('src', 'variable', { initial: 5, writable: false }),
          block('fn', 'function', { waveform: 'dc', amplitude: 2, offset: 0 }, { amplitude: 7 }),
        ],
        [connection('c1', ['src', 'v'], ['fn', 'amplitude'])],
      ),
    )
    fnWired.advance(1)
    expect(fnWired.blocks[1].outputValues[0]).toBeCloseTo(5)

    const sat = compileOrThrow(
      projectWith([block('sat', 'saturation', { min: -1, max: 1 }, { u: 5, min: 0, max: 3 })], []),
    )
    sat.advance(1)
    expect(sat.blocks[0].outputValues[0]).toBeCloseTo(3)
  })

  it('组件实例输入和组件内部块都支持直接设定值', () => {
    const component: ComponentDefinition = {
      id: 'add-one',
      name: '加一',
      description: '',
      inputs: [{ id: 'in1', label: '输入' }],
      outputs: [{ id: 'out1', label: '输出' }],
      params: [],
      blocks: [
        block('in', 'componentInput', { portId: 'in1' }),
        block('sum', 'sum', { signs: [1, 1, 0, 0] }, { b: 1 }),
        block('out', 'componentOutput', { portId: 'out1' }),
      ],
      connections: [
        connection('c1', ['in', 'y'], ['sum', 'a']),
        connection('c2', ['sum', 'y'], ['out', 'u']),
      ],
    }
    const project = projectWith(
      [
        block('inst', 'component', { componentId: 'add-one' }, { in1: 3 }),
        block('scope', 'scope', { bufferSize: 1000, timeWindow: 1 }),
      ],
      [connection('c1', ['inst', 'out1'], ['scope', 'ch1'])],
      [component],
    )
    expect(validateProject(project).filter((issue) => issue.severity === 'error')).toEqual([])
    const simulation = compileOrThrow(project)
    simulation.advance(1)
    expect(simulation.getScopeFrames()[0].channels[0].data[0]).toBeCloseTo(4)
    simulation.updateInputValues('inst', { in1: 10 })
    simulation.advance(1)
    expect(simulation.getScopeFrames()[0].channels[0].data[1]).toBeCloseTo(11)
  })

  it('导入旧工程时把函数 / 饱和的历史参数迁移到统一的 inputValues', () => {
    const source: Project = projectWith(
      [
        block('fn', 'function', { waveform: 'dc', amplitude: 2, frequency: 10, offset: 0 }),
        block('sat', 'saturation', { min: -2, max: 2 }, { u: 1 }),
      ],
      [],
    )
    const hydrated = hydrateBuiltinProject(source)
    const fn = hydrated.blocks[0]
    const sat = hydrated.blocks[1]
    expect(fn.inputValues).toEqual({ amplitude: 2, frequency: 10, offset: 0 })
    expect(fn.params).not.toHaveProperty('amplitude')
    expect(sat.inputValues).toEqual({ u: 1, min: -2, max: 2 })
    expect(sat.params).not.toHaveProperty('min')
    expect(compileProject(hydrated).simulation).not.toBeNull()
  })

  it('bool / trigger 端口设定值只能是 0 或 1，并按声明类型传播信号语义', () => {
    const gate = block('gate', 'and', {}, { a: 1, b: 0 })
    expect(validateProject(projectWith([gate], [])).filter((i) => i.severity === 'error')).toEqual(
      [],
    )
    const simulation = compileOrThrow(projectWith([gate], []))
    simulation.advance(1)
    expect(simulation.blocks[0].outputValues[0]).toBeCloseTo(0)

    const invalid = validateProject(projectWith([block('gate', 'and', {}, { a: 2 })], []))
    expect(
      invalid.some(
        (issue) =>
          issue.severity === 'error' &&
          issue.message.includes('布尔输入') &&
          issue.message.includes('0 或 1'),
      ),
    ).toBe(true)

    const component: ComponentDefinition = {
      id: 'bool-pass',
      name: '布尔直通',
      description: '',
      inputs: [{ id: 'in1', label: 'in', kind: 'bool' }],
      outputs: [{ id: 'out1', label: 'out', kind: 'bool' }],
      params: [],
      blocks: [
        block('in', 'componentInput', { portId: 'in1' }),
        block('out', 'componentOutput', { portId: 'out1' }),
      ],
      connections: [connection('c1', ['in', 'y'], ['out', 'u'])],
    }
    const instance = block('inst', 'component', { componentId: 'bool-pass' }, { in1: 1 })
    const types = inferSignalTypes([instance], [], [component])
    expect(types.get('inst:out1')).toBe('bool')
    expect(
      validateProject(
        projectWith(
          [block('inst', 'component', { componentId: 'bool-pass' }, { in1: 1 })],
          [],
          [component],
        ),
      ).filter((issue) => issue.severity === 'error'),
    ).toEqual([])
    expect(
      validateProject(
        projectWith(
          [block('inst', 'component', { componentId: 'bool-pass' }, { in1: 3 })],
          [],
          [component],
        ),
      ).some((issue) => issue.message.includes('0 或 1')),
    ).toBe(true)
  })
})
