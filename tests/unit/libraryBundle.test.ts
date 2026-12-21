import { beforeEach, describe, expect, it, vi } from 'vitest'
import { parseComponentLibraryPackage, loadLocalComponents } from '../../src/components/library'
import {
  loadLocalFunctionModules,
  parseFunctionModulePackage,
} from '../../src/functions/moduleLibrary'
import { importLibraryPackage } from '../../src/editor/libraryImport'
import { buildExportBundle } from '../../src/editor/libraryExport'
import {
  createEmptyProject,
  type ComponentDefinition,
  type FunctionModuleDefinition,
  type Project,
} from '../../src/schema/project'
import { buildLibraryBundle } from '../../src/schema/libraryBundle'
import { useProjectStore } from '../../src/store/projectStore'
import { useViewStore } from '../../src/store/viewStore'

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

function makeComponent(
  id: string,
  name: string,
  blocks: ComponentDefinition['blocks'] = [],
): ComponentDefinition {
  return {
    id,
    name,
    description: '',
    libraryId: 'proj-lib',
    libraryName: '工程库',
    inputs: [],
    outputs: [],
    params: [],
    blocks,
    connections: [],
  }
}

function makeFunctionModule(id: string, name: string): FunctionModuleDefinition {
  return {
    id,
    name,
    description: '',
    libraryId: 'proj-lib',
    libraryName: '工程库',
    source: `function init() {
  this.value = 0
}

function step() {
  this.value += 1
  return { y: this.value }
}

function get() {
  return { value: this.value }
}

module.exports = { init, step, get }`,
    params: [],
    methods: [
      {
        name: 'step',
        label: '步进',
        inputs: [],
        outputs: [{ id: 'y', label: 'y', kind: 'number' }],
      },
    ],
    getter: { name: 'get', label: '读取状态', fields: [{ id: 'value', label: '值' }] },
  }
}

function makeProject(overrides: Partial<Project> = {}): Project {
  return {
    ...createEmptyProject('导出测试'),
    ...overrides,
  }
}

describe('组件与函数统一导出包', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', createMemoryStorage())
    useProjectStore.getState().loadProject(makeProject())
  })

  it('统一导出包可被组件库与函数库解析', () => {
    const component = makeComponent('comp-a', '组件 A')
    const module = makeFunctionModule('fn-a', '函数 A')
    const bundle = buildLibraryBundle({
      name: '组合库',
      components: [component],
      functions: [module],
    })
    expect(bundle.format).toBe('loopsong-library-bundle')
    const text = JSON.stringify(bundle)

    const componentParsed = parseComponentLibraryPackage(text)
    expect(componentParsed.name).toBe('组合库')
    expect(componentParsed.components.map((entry) => entry.id)).toEqual(['comp-a'])
    expect(componentParsed.functions?.map((entry) => entry.id)).toEqual(['fn-a'])

    const functionParsed = parseFunctionModulePackage(text)
    expect(functionParsed.name).toBe('组合库')
    expect(functionParsed.modules.map((entry) => entry.id)).toEqual(['fn-a'])
    expect(functionParsed.components?.map((entry) => entry.id)).toEqual(['comp-a'])
  })

  it('选中组件时自动包含嵌套依赖组件与内部引用的函数对象', () => {
    const inner = makeComponent('inner', '内层组件')
    const outer = makeComponent('outer', '外层组件', [
      {
        id: 'inner_ref',
        type: 'component',
        name: '内层',
        position: { x: 0, y: 0 },
        params: { componentId: 'inner' },
      },
      {
        id: 'fn_ref',
        type: 'functionCall',
        name: '函数调用',
        position: { x: 120, y: 0 },
        params: { moduleId: 'fn-ref', method: 'step', instanceId: 'default' },
      },
    ])
    const module = makeFunctionModule('fn-ref', '被引用函数')
    const project = makeProject({ components: [inner, outer], functionModules: [module] })
    const bundle = buildExportBundle(project, '依赖导出', ['outer'], [])
    expect(bundle.components.map((entry) => entry.id).sort()).toEqual(['inner', 'outer'])
    expect(bundle.functions.map((entry) => entry.id)).toEqual(['fn-ref'])
  })

  it('导入统一导出包时重映射冲突 id 并同步组件内部引用', () => {
    const existingInner = makeComponent('inner', '现有内层')
    const existingModule = makeFunctionModule('fn', '现有函数')
    useProjectStore
      .getState()
      .loadProject(makeProject({ components: [existingInner], functionModules: [existingModule] }))

    const importedInner = makeComponent('inner', '导入内层')
    const importedOuter = makeComponent('outer', '导入外层', [
      {
        id: 'inner_ref',
        type: 'component',
        name: '内层',
        position: { x: 0, y: 0 },
        params: { componentId: 'inner' },
      },
      {
        id: 'fn_ref',
        type: 'functionCall',
        name: '函数调用',
        position: { x: 120, y: 0 },
        params: { moduleId: 'fn', method: 'step', instanceId: 'default' },
      },
    ])
    const importedModule = makeFunctionModule('fn', '导入函数')
    const outcome = importLibraryPackage({
      name: '导入库',
      components: [importedOuter, importedInner],
      functions: [importedModule],
    })

    expect(outcome.components).toHaveLength(2)
    const savedOuter = outcome.components.find((entry) => entry.id === 'outer')
    const savedInner = outcome.components.find((entry) => entry.id !== 'outer')
    expect(savedInner).toBeDefined()
    expect(savedInner!.id).not.toBe('inner')
    expect(savedInner!.libraryName).toBe('导入库')
    expect(savedOuter).toBeDefined()
    const innerRef = savedOuter!.blocks.find((block) => block.id === 'inner_ref')
    expect(innerRef?.params.componentId).toBe(savedInner!.id)

    expect(outcome.functions).toHaveLength(1)
    const savedModule = outcome.functions[0]!
    expect(savedModule.id).not.toBe('fn')
    const fnRef = savedOuter!.blocks.find((block) => block.id === 'fn_ref')
    expect(fnRef?.params.moduleId).toBe(savedModule.id)

    expect(loadLocalComponents().map((entry) => entry.id)).toEqual(
      expect.arrayContaining(['outer', savedInner!.id]),
    )
    expect(loadLocalFunctionModules().map((entry) => entry.id)).toContain(savedModule.id)
    expect(
      useViewStore.getState().libraryGroupExpanded[`component:${outcome.componentLibraryId}`],
    ).toBe(true)
    expect(
      useViewStore.getState().libraryGroupExpanded[`function:${outcome.functionLibraryId}`],
    ).toBe(true)
  })
})
