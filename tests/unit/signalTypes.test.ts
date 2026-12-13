import { describe, expect, it } from 'vitest'
import { builtinComponents } from '../../src/components/presets'
import { collectComponentDependencies } from '../../src/components/definitions'
import { inferSignalTypes } from '../../src/components/signalTypes'
import { functionDefaultParams } from '../../src/functions/definitions'
import { builtinFunctions } from '../../src/functions/presets'
import type { BlockInstance, ComponentDefinition, Connection } from '../../src/schema/project'

function block(id: string, type: string, params: Record<string, unknown> = {}): BlockInstance {
  return {
    id,
    type,
    name: id,
    position: { x: 0, y: 0 },
    params,
    trigger: { period: 1, offset: 0, priority: 0 },
  }
}

function connection(id: string, from: [string, string], to: [string, string]): Connection {
  return { id, from: { blockId: from[0], port: from[1] }, to: { blockId: to[0], port: to[1] } }
}

function deps(component: ComponentDefinition): ComponentDefinition[] {
  return collectComponentDependencies(component, builtinComponents)
}

describe('信号类型推导', () => {
  it('逻辑运算输出 bool，并沿选择、采样保持和单位延迟传播', () => {
    const blocks = [
      block('cmpA', 'compare'),
      block('cmpB', 'compare'),
      block('gate', 'and'),
      block('hold', 'sampleHold', { initial: 0 }),
      block('delay', 'unitDelay', { initial: 0 }),
    ]
    const connections = [
      connection('c1', ['cmpA', 'y'], ['gate', 'a']),
      connection('c2', ['cmpB', 'y'], ['gate', 'b']),
      connection('c3', ['gate', 'y'], ['hold', 'u']),
      connection('c4', ['gate', 'y'], ['delay', 'u']),
    ]
    const types = inferSignalTypes(blocks, connections, [])
    expect(types.get('cmpA:y')).toBe('bool')
    expect(types.get('cmpB:y')).toBe('bool')
    expect(types.get('gate:y')).toBe('bool')
    expect(types.get('hold:y')).toBe('bool')
    expect(types.get('delay:y')).toBe('bool')
  })

  it('类型推导与块在数组中的顺序无关', () => {
    const blocks = [block('gate', 'and'), block('cmpA', 'compare'), block('cmpB', 'compare')]
    const connections = [
      connection('c1', ['cmpA', 'y'], ['gate', 'a']),
      connection('c2', ['cmpB', 'y'], ['gate', 'b']),
    ]
    const types = inferSignalTypes(blocks, connections, [])
    expect(types.get('gate:y')).toBe('bool')
  })

  it('算术乘法不再承担 bool 逻辑推导', () => {
    const blocks = [block('cmpA', 'compare'), block('cmpB', 'compare'), block('mul', 'multiply')]
    const connections = [
      connection('c1', ['cmpA', 'y'], ['mul', 'a']),
      connection('c2', ['cmpB', 'y'], ['mul', 'b']),
    ]
    const types = inferSignalTypes(blocks, connections, [])
    expect(types.get('mul:y')).toBe('number')
  })

  it('普通数值运算保持 number', () => {
    const blocks = [
      block('src', 'constant', { value: 2 }),
      block('gain', 'gain', { k: 2 }),
      block('mul', 'multiply'),
    ]
    const connections = [
      connection('c1', ['src', 'v'], ['gain', 'u']),
      connection('c2', ['gain', 'y'], ['mul', 'a']),
      connection('c3', ['src', 'v'], ['mul', 'b']),
    ]
    const types = inferSignalTypes(blocks, connections, [])
    expect(types.get('src:v')).toBe('number')
    expect(types.get('gain:y')).toBe('number')
    expect(types.get('mul:y')).toBe('number')
  })

  it('触发输出结构上是 trigger', () => {
    const blocks = [block('cmp', 'compare'), block('trig', 'triggerOut')]
    const connections = [connection('c1', ['cmp', 'y'], ['trig', 'u'])]
    const types = inferSignalTypes(blocks, connections, [])
    expect(types.get('trig:trig')).toBe('trigger')
  })

  it('分析器与功率计的 data_ready 经过脉冲器推导为 trigger，locked 推导为 bool', () => {
    const cases = [
      {
        id: 'builtin.diansai-sin-analyzer',
        dataReady: 'out7',
        locked: 'out8',
      },
      {
        id: 'builtin.diansai-power-meter',
        dataReady: 'out8',
        locked: 'out9',
      },
    ]
    for (const entry of cases) {
      const component = builtinComponents.find((candidate) => candidate.id === entry.id)
      if (!component) {
        throw new Error(`缺少组件 ${entry.id}`)
      }
      const types = inferSignalTypes(
        [block('inst', 'component', { componentId: component.id })],
        [],
        deps(component),
      )
      expect(types.get(`inst:${entry.dataReady}`)).toBe('trigger')
      expect(types.get(`inst:${entry.locked}`)).toBe('bool')
    }
  })

  it('函数接口声明的输出类型参与推导', () => {
    const analyzer = builtinFunctions.find((entry) => entry.id === 'builtin.fn.sin-analyzer')
    if (!analyzer) {
      throw new Error('缺少正弦分析器函数示例')
    }
    const types = inferSignalTypes(
      [block('fn', 'userFunction', functionDefaultParams(analyzer))],
      [],
      [],
    )
    expect(types.get('fn:rms')).toBe('number')
    expect(types.get('fn:data_ready')).toBe('trigger')
    expect(types.get('fn:locked')).toBe('bool')
  })

  it('接到组件触发输入后，输出在这条连线上成为 trigger', () => {
    const analyzer = builtinComponents.find(
      (component) => component.id === 'builtin.diansai-sin-analyzer',
    )
    const pi = builtinComponents.find((component) => component.id === 'builtin.diansai-pi')
    if (!analyzer || !pi) {
      throw new Error('缺少正弦分析器或 PI')
    }
    const components = new Map<string, ComponentDefinition>()
    for (const component of [analyzer, pi]) {
      for (const entry of deps(component)) {
        components.set(entry.id, entry)
      }
    }
    const blocks = [
      block('analyzer', 'component', { componentId: analyzer.id }),
      block('pi', 'component', { componentId: pi.id }),
    ]
    const connections = [connection('c1', ['analyzer', 'out7'], ['pi', '__trigger'])]
    const types = inferSignalTypes(blocks, connections, Array.from(components.values()))
    expect(types.get('analyzer:out7')).toBe('trigger')
    expect(types.get('analyzer:out1')).toBe('number')
  })
})
