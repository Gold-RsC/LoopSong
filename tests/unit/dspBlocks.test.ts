import { describe, expect, it } from 'vitest'
import { compileProject } from '../../src/engine/compile'
import type { BlockInstance, Connection, Project } from '../../src/schema/project'

function block(
  id: string,
  type: string,
  params: Record<string, unknown> = {},
  trigger = { period: 1, offset: 0, priority: 0 },
): BlockInstance {
  return { id, type, name: id, position: { x: 0, y: 0 }, params, trigger }
}

function connection(id: string, from: [string, string], to: [string, string]): Connection {
  return { id, from: { blockId: from[0], port: from[1] }, to: { blockId: to[0], port: to[1] } }
}

function projectWith(blocks: BlockInstance[], connections: Connection[]): Project {
  return {
    version: 1,
    meta: { name: 'dsp-blocks', createdAt: '', updatedAt: '' },
    global: { tickRate: 20000, mode: 'max' },
    blocks,
    connections,
    components: [],
  }
}

describe('DSP 基础块', () => {
  it('单位延迟在反馈环中提供严格一拍延迟', () => {
    const project = projectWith(
      [
        block('c', 'variable', { initial: 1 }),
        block('d', 'unitDelay'),
        block('s', 'sum', { signs: [1, 1, 0, 0] }),
        block('scope', 'scope', { bufferSize: 100, timeWindow: 1 }),
      ],
      [
        connection('c1', ['c', 'v'], ['s', 'a']),
        connection('c2', ['d', 'y'], ['s', 'b']),
        connection('c3', ['s', 'y'], ['d', 'u']),
        connection('c4', ['s', 'y'], ['scope', 'ch1']),
      ],
    )
    const { simulation, issues } = compileProject(project)
    expect(issues.filter((issue) => issue.severity === 'error')).toEqual([])
    expect(simulation).not.toBeNull()
    if (!simulation) {
      return
    }
    simulation.advance(5)
    expect(Array.from(simulation.getScopeFrames()[0].channels[0].data)).toEqual([1, 2, 3, 4, 5])
  })

  it('仿真时钟输出当前时间与步长', () => {
    const project = projectWith(
      [block('clock', 'clock'), block('scope', 'scope', { bufferSize: 100, timeWindow: 1 })],
      [
        connection('c1', ['clock', 't'], ['scope', 'ch1']),
        connection('c2', ['clock', 'dt'], ['scope', 'ch2']),
      ],
    )
    const { simulation } = compileProject(project)
    expect(simulation).not.toBeNull()
    if (!simulation) {
      return
    }
    simulation.advance(3)
    const frame = simulation.getScopeFrames()[0]
    const times = Array.from(frame.channels[0].data)
    expect(times[0]).toBe(0)
    expect(times[1]).toBeCloseTo(1 / 20000, 9)
    expect(times[2]).toBeCloseTo(2 / 20000, 9)
    const steps = Array.from(frame.channels[1].data)
    for (const step of steps) {
      expect(step).toBeCloseTo(1 / 20000, 9)
    }
  })

  it('正弦 / 余弦 / 归一化角度输出一致', () => {
    const project = projectWith(
      [
        block('angle', 'constant', { value: -Math.PI / 2 }),
        block('trig', 'sinCos'),
        block('scope', 'scope', { bufferSize: 100, timeWindow: 1 }),
      ],
      [
        connection('c1', ['angle', 'v'], ['trig', 'theta']),
        connection('c2', ['trig', 'sin'], ['scope', 'ch1']),
        connection('c3', ['trig', 'cos'], ['scope', 'ch2']),
        connection('c4', ['trig', 'angle'], ['scope', 'ch3']),
      ],
    )
    const { simulation } = compileProject(project)
    expect(simulation).not.toBeNull()
    if (!simulation) {
      return
    }
    simulation.advance(1)
    const frame = simulation.getScopeFrames()[0]
    expect(frame.channels[0].data[0]).toBeCloseTo(-1)
    expect(frame.channels[1].data[0]).toBeCloseTo(0)
    expect(frame.channels[2].data[0]).toBeCloseTo((3 * Math.PI) / 2)
  })

  it('正弦查表模式与模板 512 点 LUT 误差范围内一致', () => {
    const angle = 0.123
    const project = projectWith(
      [
        block('angle', 'constant', { value: angle }),
        block('trig', 'sinCos', { method: 'lut' }),
        block('scope', 'scope', { bufferSize: 100, timeWindow: 1 }),
      ],
      [
        connection('c1', ['angle', 'v'], ['trig', 'theta']),
        connection('c2', ['trig', 'sin'], ['scope', 'ch1']),
        connection('c3', ['trig', 'cos'], ['scope', 'ch2']),
      ],
    )
    const { simulation } = compileProject(project)
    expect(simulation).not.toBeNull()
    if (!simulation) {
      return
    }
    simulation.advance(1)
    const frame = simulation.getScopeFrames()[0]
    expect(frame.channels[0].data[0]).toBeCloseTo(Math.sin(angle), 5)
    expect(frame.channels[1].data[0]).toBeCloseTo(Math.cos(angle), 5)
    expect(Math.abs(frame.channels[0].data[0] - Math.sin(angle))).toBeLessThan(2e-5)
    expect(Math.abs(frame.channels[1].data[0] - Math.cos(angle))).toBeLessThan(2e-5)
  })

  it('开方、反正切、比较与选择按定义工作', () => {
    const project = projectWith(
      [
        block('nine', 'constant', { value: 9 }),
        block('neg', 'constant', { value: -4 }),
        block('sqrt9', 'sqrt'),
        block('sqrtNeg', 'sqrt'),
        block('one', 'constant', { value: 1 }),
        block('zero', 'constant', { value: 0 }),
        block('atan', 'atan2'),
        block('two', 'constant', { value: 2 }),
        block('oneB', 'constant', { value: 1 }),
        block('cmp', 'compare', { mode: 'gt' }),
        block('five', 'constant', { value: 5 }),
        block('seven', 'constant', { value: 7 }),
        block('sel', 'select'),
        block('scope', 'scope', { bufferSize: 100, timeWindow: 1 }),
      ],
      [
        connection('c1', ['nine', 'v'], ['sqrt9', 'u']),
        connection('c2', ['neg', 'v'], ['sqrtNeg', 'u']),
        connection('c3', ['one', 'v'], ['atan', 'y']),
        connection('c4', ['zero', 'v'], ['atan', 'x']),
        connection('c5', ['two', 'v'], ['cmp', 'a']),
        connection('c6', ['oneB', 'v'], ['cmp', 'b']),
        connection('c7', ['cmp', 'y'], ['sel', 'cond']),
        connection('c8', ['five', 'v'], ['sel', 'a']),
        connection('c9', ['seven', 'v'], ['sel', 'b']),
        connection('c10', ['sqrt9', 'y'], ['scope', 'ch1']),
        connection('c11', ['sqrtNeg', 'y'], ['scope', 'ch2']),
        connection('c12', ['atan', 'theta'], ['scope', 'ch3']),
        connection('c13', ['cmp', 'y'], ['scope', 'ch4']),
        connection('c14', ['sel', 'y'], ['scope', 'ch5']),
      ],
    )
    const { simulation } = compileProject(project)
    expect(simulation).not.toBeNull()
    if (!simulation) {
      return
    }
    simulation.advance(1)
    const frame = simulation.getScopeFrames()[0]
    expect(frame.channels[0].data[0]).toBeCloseTo(3)
    expect(frame.channels[1].data[0]).toBe(0)
    expect(frame.channels[2].data[0]).toBeCloseTo(Math.PI / 2)
    expect(frame.channels[3].data[0]).toBe(1)
    expect(frame.channels[4].data[0]).toBe(5)
  })

  it('累加器输出更新前值，采样保持按 enable 锁存', () => {
    const project = projectWith(
      [
        block('one', 'constant', { value: 1 }),
        block('acc', 'accumulator'),
        block('zero', 'constant', { value: 0 }),
        block('sample', 'sampleHold', { initial: 7 }),
        block('scope', 'scope', { bufferSize: 100, timeWindow: 1 }),
      ],
      [
        connection('c1', ['one', 'v'], ['acc', 'x']),
        connection('c2', ['acc', 'y'], ['scope', 'ch1']),
        connection('c3', ['acc', 'prev'], ['scope', 'ch2']),
        connection('c4', ['one', 'v'], ['sample', 'u']),
        connection('c5', ['zero', 'v'], ['sample', 'enable']),
        connection('c6', ['sample', 'y'], ['scope', 'ch3']),
      ],
    )
    const { simulation } = compileProject(project)
    expect(simulation).not.toBeNull()
    if (!simulation) {
      return
    }
    simulation.advance(3)
    const frame = simulation.getScopeFrames()[0]
    expect(Array.from(frame.channels[0].data)).toEqual([1, 2, 3])
    expect(Array.from(frame.channels[1].data)).toEqual([0, 1, 2])
    expect(Array.from(frame.channels[2].data)).toEqual([7, 7, 7])
  })

  it('常用数学函数按定义输出', () => {
    const project = projectWith(
      [
        block('neg3', 'constant', { value: -3 }),
        block('two', 'constant', { value: 2 }),
        block('twoPointSeven', 'constant', { value: 2.7 }),
        block('three', 'constant', { value: 3 }),
        block('five', 'constant', { value: 5 }),
        block('zero', 'constant', { value: 0 }),
        block('e', 'constant', { value: Math.E }),
        block('abs', 'abs'),
        block('min', 'min'),
        block('max', 'max'),
        block('pow', 'pow'),
        block('exp', 'exp'),
        block('ln', 'ln'),
        block('floor', 'round', { mode: 'floor' }),
        block('ceil', 'round', { mode: 'ceil' }),
        block('mod', 'mod'),
        block('sign', 'sign'),
      ],
      [
        connection('c1', ['neg3', 'v'], ['abs', 'u']),
        connection('c2', ['two', 'v'], ['min', 'a']),
        connection('c3', ['five', 'v'], ['min', 'b']),
        connection('c4', ['two', 'v'], ['max', 'a']),
        connection('c5', ['five', 'v'], ['max', 'b']),
        connection('c6', ['two', 'v'], ['pow', 'a']),
        connection('c7', ['three', 'v'], ['pow', 'b']),
        connection('c8', ['zero', 'v'], ['exp', 'u']),
        connection('c9', ['e', 'v'], ['ln', 'u']),
        connection('c10', ['twoPointSeven', 'v'], ['floor', 'u']),
        connection('c11', ['twoPointSeven', 'v'], ['ceil', 'u']),
        connection('c12', ['five', 'v'], ['mod', 'a']),
        connection('c13', ['three', 'v'], ['mod', 'b']),
        connection('c14', ['neg3', 'v'], ['sign', 'u']),
      ],
    )
    const { simulation } = compileProject(project)
    expect(simulation).not.toBeNull()
    if (!simulation) {
      return
    }
    simulation.advance(1)
    const value = (id: string) =>
      simulation.blocks.find((entry) => entry.id === id)?.outputValues[0]
    expect(value('abs')).toBe(3)
    expect(value('min')).toBe(2)
    expect(value('max')).toBe(5)
    expect(value('pow')).toBe(8)
    expect(value('exp')).toBe(1)
    expect(value('ln')).toBeCloseTo(1)
    expect(value('floor')).toBe(2)
    expect(value('ceil')).toBe(3)
    expect(value('mod')).toBe(2)
    expect(value('sign')).toBe(-1)
  })

  it('逻辑比较、选择与门电路按 0 / 1 语义工作', () => {
    const project = projectWith(
      [
        block('one', 'constant', { value: 1 }),
        block('zero', 'constant', { value: 0 }),
        block('two', 'constant', { value: 2 }),
        block('five', 'constant', { value: 5 }),
        block('cmp', 'compare', { mode: 'lt' }),
        block('sel', 'select'),
        block('and', 'and'),
        block('or', 'or'),
        block('not', 'not'),
        block('xor', 'xor'),
      ],
      [
        connection('c1', ['two', 'v'], ['cmp', 'a']),
        connection('c2', ['five', 'v'], ['cmp', 'b']),
        connection('c3', ['cmp', 'y'], ['sel', 'cond']),
        connection('c4', ['five', 'v'], ['sel', 'a']),
        connection('c5', ['two', 'v'], ['sel', 'b']),
        connection('c6', ['one', 'v'], ['and', 'a']),
        connection('c7', ['one', 'v'], ['and', 'b']),
        connection('c8', ['zero', 'v'], ['or', 'a']),
        connection('c9', ['one', 'v'], ['or', 'b']),
        connection('c10', ['zero', 'v'], ['not', 'u']),
        connection('c11', ['one', 'v'], ['xor', 'a']),
        connection('c12', ['one', 'v'], ['xor', 'b']),
      ],
    )
    const { simulation } = compileProject(project)
    expect(simulation).not.toBeNull()
    if (!simulation) {
      return
    }
    simulation.advance(1)
    const value = (id: string) =>
      simulation.blocks.find((entry) => entry.id === id)?.outputValues[0]
    expect(value('cmp')).toBe(1)
    expect(value('sel')).toBe(5)
    expect(value('and')).toBe(1)
    expect(value('or')).toBe(1)
    expect(value('not')).toBe(1)
    expect(value('xor')).toBe(0)
  })
})
