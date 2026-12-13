import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createEmptyFunctionDefinition,
  createFunctionFromJsSources,
  detectJsFunctionNames,
  suggestBindings,
} from '../../src/functions/import'
import {
  buildFunctionLibraryPackage,
  loadLocalFunctions,
  parseFunctionLibraryPackage,
  removeLocalFunction,
  removeLocalFunctionLibrary,
  saveLocalFunctions,
  upsertLocalFunction,
} from '../../src/functions/library'
import type { FunctionDefinition } from '../../src/functions/types'

const STORAGE_KEY = 'loopsong.function-library.v1'

function createMemoryStorage(): Storage {
  const values = new Map<string, string>()
  return {
    get length() {
      return values.size
    },
    clear: () => values.clear(),
    getItem: (key) => values.get(key) ?? null,
    key: (index) => [...values.keys()][index] ?? null,
    removeItem: (key) => {
      values.delete(key)
    },
    setItem: (key, value) => {
      values.set(key, value)
    },
  }
}

function makeFunction(id: string, overrides: Partial<FunctionDefinition> = {}): FunctionDefinition {
  return {
    id,
    name: id,
    description: '',
    libraryId: 'lib-test',
    libraryName: '测试函数库',
    inputs: [{ id: 'u', label: 'u' }],
    outputs: [{ id: 'y', label: 'y' }],
    params: [],
    implementation: 'module.exports = { update(ctx) { return { y: ctx.inputs.u } } }',
    bindings: { update: 'update' },
    ...overrides,
  }
}

describe('本地函数库存储', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', createMemoryStorage())
  })

  it('upsert 新增与更新函数，不产生重复 id', () => {
    upsertLocalFunction(makeFunction('fn-a'))
    upsertLocalFunction(makeFunction('fn-b'))
    upsertLocalFunction(makeFunction('fn-a', { name: '修改后的 A' }))
    const loaded = loadLocalFunctions()
    expect(loaded.map((entry) => entry.id)).toEqual(['fn-a', 'fn-b'])
    expect(loaded[0].name).toBe('修改后的 A')
  })

  it('删除单个函数与整个函数库', () => {
    upsertLocalFunction(makeFunction('fn-a'))
    upsertLocalFunction(makeFunction('fn-b', { libraryId: 'lib-other' }))
    removeLocalFunction('fn-a')
    expect(loadLocalFunctions().map((entry) => entry.id)).toEqual(['fn-b'])
    removeLocalFunctionLibrary('lib-other')
    expect(loadLocalFunctions()).toEqual([])
  })

  it('不把 builtin. 前缀的内置示例写入本地库', () => {
    upsertLocalFunction(makeFunction('builtin.fn.pi'))
    saveLocalFunctions([makeFunction('builtin.fn.qpr')])
    expect(loadLocalFunctions()).toEqual([])
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify([makeFunction('builtin.fn.sin-analyzer'), makeFunction('fn-local')]),
    )
    expect(loadLocalFunctions().map((entry) => entry.id)).toEqual(['fn-local'])
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]')).toHaveLength(1)
  })

  it('忽略损坏的本地数据', () => {
    localStorage.setItem(STORAGE_KEY, '{not-json')
    expect(loadLocalFunctions()).toEqual([])
    saveLocalFunctions([makeFunction('fn-good')])
    expect(loadLocalFunctions().map((entry) => entry.id)).toEqual(['fn-good'])
  })
})

describe('函数库导入导出包', () => {
  it('导出函数库包后可重新解析', () => {
    const pkg = buildFunctionLibraryPackage('lib-test', '测试函数库', [
      makeFunction('fn-a'),
      makeFunction('fn-b'),
    ])
    expect(pkg.format).toBe('loopsong-function-library')
    expect(pkg.functions.every((entry) => entry.libraryId === 'lib-test')).toBe(true)
    const parsed = parseFunctionLibraryPackage(JSON.stringify(pkg))
    expect(parsed.name).toBe('测试函数库')
    expect(parsed.functions.map((entry) => entry.id)).toEqual(['fn-a', 'fn-b'])
  })

  it('兼容单函数导出格式', () => {
    const parsed = parseFunctionLibraryPackage(
      JSON.stringify({
        format: 'loopsong-function',
        version: 1,
        function: makeFunction('fn-single', { libraryName: '单函数库' }),
      }),
    )
    expect(parsed.name).toBe('单函数库')
    expect(parsed.functions.map((entry) => entry.id)).toEqual(['fn-single'])
  })

  it('拒绝未知格式', () => {
    expect(() => parseFunctionLibraryPackage('{}')).toThrow()
  })
})

describe('JS 源码导入与绑定推断', () => {
  it('从 JS 源文件推断 Init / Update / Reset / Trigger', () => {
    const definition = createFunctionFromJsSources([
      {
        name: 'kalman.js',
        content: `function Kalman_Filter_Init(ctx) { ctx.state = {} }
function Kalman_Filter_Update(ctx) { return { y: ctx.inputs.u } }
function Kalman_Filter_Reset(ctx) { ctx.state = {} }
function Kalman_Filter_Trigger(ctx) { return true }
module.exports = {
  Kalman_Filter_Init,
  Kalman_Filter_Update,
  Kalman_Filter_Reset,
  Kalman_Filter_Trigger,
}`,
      },
    ])
    expect(definition.name).toBe('kalman')
    expect(definition.bindings).toEqual({
      init: 'Kalman_Filter_Init',
      update: 'Kalman_Filter_Update',
      reset: 'Kalman_Filter_Reset',
      trigger: 'Kalman_Filter_Trigger',
    })
    expect(definition.implementation).toContain('function Kalman_Filter_Update(ctx)')
    expect(definition.implementation).toContain('function Kalman_Filter_Trigger(ctx)')
  })

  it('导入无导出的 JS 源码时自动补齐 module.exports', () => {
    const definition = createFunctionFromJsSources([
      {
        name: 'gain.js',
        content: 'function update(ctx) { return { y: ctx.inputs.u * 2 } }',
      },
    ])
    expect(definition.bindings.update).toBe('update')
    expect(definition.implementation).toContain('module.exports.update =')
    expect(definition.implementation).toContain('function update(ctx)')
  })

  it('识别函数名并优先匹配标准生命周期名称', () => {
    expect(detectJsFunctionNames('const update = (ctx) => ctx')).toEqual(['update'])
    expect(suggestBindings(['Init', 'Update', 'Reset', 'Is_Trigger'])).toEqual({
      init: 'Init',
      update: 'Update',
      reset: 'Reset',
      trigger: 'Is_Trigger',
    })
    expect(suggestBindings(['init', 'update', 'dataReady']).trigger).toBe('dataReady')
    expect(
      suggestBindings(['Sin_Analyzer_Init', 'Sin_Analyzer_Update', 'Sin_Analyzer_Data_Ready'])
        .trigger,
    ).toBe('Sin_Analyzer_Data_Ready')
  })

  it('新建函数提供可直接运行的默认实现', () => {
    const definition = createEmptyFunctionDefinition()
    expect(definition.bindings.update).toBe('update')
    expect(definition.implementation).toContain('module.exports = { update }')
    expect(definition.inputs.map((port) => port.id)).toEqual(['u'])
    expect(definition.outputs.map((port) => port.id)).toEqual(['y'])
  })
})
