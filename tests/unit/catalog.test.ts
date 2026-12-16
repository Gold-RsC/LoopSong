import { describe, expect, it } from 'vitest'
import {
  blockCategories,
  blockDefinitions,
  getBlockDefinition,
  getBlockCategory,
  resolveParams,
} from '../../src/blocks/catalog'

describe('元件目录', () => {
  it('包含信号源、触发、数学、逻辑、控制器、示波器、组件与函数八类', () => {
    expect(blockCategories.map((category) => category.id)).toEqual([
      'source',
      'trigger',
      'math',
      'logic',
      'controller',
      'scope',
      'component',
      'function',
    ])
  })

  it('元件类型与分类颜色唯一', () => {
    const types = blockDefinitions.map((definition) => definition.type)
    expect(new Set(types).size).toBe(types.length)
    const colors = blockCategories.map((category) => category.color)
    expect(new Set(colors).size).toBe(colors.length)
  })

  it('原生控制器块已隐藏，控制器改由组件库提供', () => {
    for (const type of ['pOnly', 'pi', 'pd', 'pid', 'pr', 'qpr']) {
      expect(getBlockDefinition(type)?.hidden, type).toBe(true)
    }
  })

  it('每个元件都有合法端口，且不再带块级触发调度配置', () => {
    for (const definition of blockDefinitions) {
      expect('defaultTrigger' in definition).toBe(false)
      expect('continuous' in definition).toBe(false)
      expect(
        definition.outputs.length > 0 || definition.type === 'scope' || definition.type === 'probe',
      ).toBe(true)
      const ports = [...definition.inputs, ...definition.outputs].map((port) => port.id)
      expect(new Set(ports).size).toBe(ports.length)
    }
  })

  it('数显笔提供探针与可选参考输入且没有输出端口', () => {
    const probe = getBlockDefinition('probe')
    expect(probe?.category).toBe('scope')
    expect(probe?.inputs.map((port) => port.id)).toEqual(['u', 'ref'])
    expect(probe?.inputs[1]?.optional).toBe(true)
    expect(probe?.outputs).toEqual([])
    expect(probe?.fields.map((field) => field.key)).toEqual([
      'unit',
      'decimals',
      'showMinMax',
      'hold',
    ])
    expect(probe?.defaultParams).toEqual({
      unit: '',
      decimals: 3,
      showMinMax: true,
      hold: false,
    })
  })

  it('逻辑输入的期望类型声明为 bool', () => {
    for (const type of ['and', 'or', 'not', 'xor']) {
      expect(
        getBlockDefinition(type)?.inputs.every((port) => port.kind === 'bool'),
        type,
      ).toBe(true)
    }
    expect(getBlockDefinition('select')?.inputs.find((port) => port.id === 'cond')?.kind).toBe(
      'bool',
    )
    expect(
      getBlockDefinition('sampleHold')?.inputs.find((port) => port.id === 'enable')?.kind,
    ).toBe('bool')
    expect(
      getBlockDefinition('accumulator')?.inputs.find((port) => port.id === 'reset')?.kind,
    ).toBe('bool')
    expect(getBlockDefinition('triggerOut')?.inputs[0]?.kind).toBe('bool')
    expect(getBlockDefinition('triggerClock')?.category).toBe('trigger')
    expect(getBlockDefinition('triggerStart')?.category).toBe('trigger')
  })

  it('默认参数覆盖所有可编辑字段', () => {
    for (const definition of blockDefinitions) {
      for (const field of definition.fields) {
        expect(definition.defaultParams).toHaveProperty(field.key)
      }
    }
  })

  it('变量块只保留初始值，不再提供单位 / 写入开关 / 噪声参数', () => {
    const definition = getBlockDefinition('variable')
    expect(definition?.fields.map((field) => field.key)).toEqual(['initial'])
    expect(definition?.defaultParams).toEqual({ initial: 0 })
  })

  it('resolveParams 合并默认值且不共享引用', () => {
    const definition = getBlockDefinition('sum')
    expect(definition).toBeDefined()
    if (!definition) {
      return
    }
    const first = resolveParams(definition, { signs: [1, -1, 0, 0] })
    const second = resolveParams(definition, {})
    expect(first.signs).toEqual([1, -1, 0, 0])
    expect(second.signs).toEqual([1, 1, 1, 1])
    ;(first.signs as number[]).push(9)
    expect(second.signs).toHaveLength(4)
  })

  it('未知分类回退到第一个分类', () => {
    expect(getBlockCategory('unknown' as never).id).toBe('source')
  })
})
