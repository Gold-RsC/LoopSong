import { beforeEach, describe, expect, it } from 'vitest'
import { builtinFunctionModules } from '../../src/functions/builtinModules'
import {
  createEmptyFunctionModule,
  createFunctionModuleFromSource,
} from '../../src/functions/moduleLibrary'
import { semanticBaseFromId, toSnakeCaseId, uniqueSemanticId } from '../../src/lib/id'
import { createEmptyProject } from '../../src/schema/project'
import { validateProject } from '../../src/schema/validate'
import { useProjectStore } from '../../src/store/projectStore'

describe('英文语义标识符工具', () => {
  it('转换为 snake_case 并生成不重复的 _序号 标识', () => {
    expect(toSnakeCaseId('functionCall')).toBe('function_call')
    expect(toSnakeCaseId('pOnly')).toBe('p_only')
    expect(toSnakeCaseId('builtin.diansai-pi')).toBe('builtin_diansai_pi')
    expect(toSnakeCaseId('2nd filter')).toBe('n_2nd_filter')
    expect(toSnakeCaseId('中文')).toBe('')

    const existing = new Set(['gain_1', 'gain_2'])
    expect(uniqueSemanticId('gain', existing)).toBe('gain_3')
    expect(uniqueSemanticId('pid_voltage', existing)).toBe('pid_voltage_1')
    expect(uniqueSemanticId('中文', existing, 'component')).toBe('component_1')
    expect(semanticBaseFromId('gain_7', 'block')).toBe('gain')
    expect(semanticBaseFromId('b-legacy-uuid', 'gain')).toBe('gain')
  })
})

describe('界面创建的元件 / 组件 / 函数使用英文唯一标识', () => {
  beforeEach(() => {
    useProjectStore.getState().loadProject(createEmptyProject('语义 ID'))
  })

  it('同类元件按 gain_1 / gain_2 递增，中文名仅作为显示名称', () => {
    const store = useProjectStore.getState()
    const first = store.addBlock('gain', { x: 0, y: 0 })
    const second = store.addBlock('gain', { x: 240, y: 0 })
    expect(first).toBe('gain_1')
    expect(second).toBe('gain_2')
    const blocks = useProjectStore.getState().project.blocks
    expect(blocks.map((block) => block.name)).toEqual(['增益 1', '增益 2'])
    expect(blocks.map((block) => block.id)).toEqual(['gain_1', 'gain_2'])

    const duplicated = useProjectStore.getState().duplicateBlocks(['gain_1'])
    expect(duplicated).toEqual(['gain_3'])
    const afterDuplicate = useProjectStore.getState().project.blocks
    expect(afterDuplicate[2]).toMatchObject({
      id: 'gain_3',
      name: '增益 1 副本',
    })
  })

  it('组件定义与组件实例块使用独立且不重复的英文标识', () => {
    const store = useProjectStore.getState()
    const firstComponent = store.createEmptyComponent({ x: 0, y: 0 })
    expect(firstComponent).toBe('component_1')
    const project = useProjectStore.getState().project
    expect(project.components[0]).toMatchObject({
      id: 'component_1',
      name: '新组件 1',
    })
    expect(project.blocks[project.blocks.length - 1]).toMatchObject({
      id: 'component_block_1',
      type: 'component',
      name: '新组件 1',
      params: { componentId: 'component_1' },
    })

    const inputPort = useProjectStore.getState().addComponentPort('component_1', 'input')
    expect(inputPort).toBe('in1')
    const outputPort = useProjectStore.getState().addComponentPort('component_1', 'output')
    expect(outputPort).toBe('out1')
    const paramId = useProjectStore.getState().addComponentParam('component_1')
    expect(paramId).toBe('p1')
    const innerBlocks = useProjectStore
      .getState()
      .project.components[0].blocks.map((block) => block.id)
    expect(innerBlocks).toEqual(['component_input_1', 'component_output_1', 'component_param_1'])

    useProjectStore.getState().exitComponentEditor()
    const secondComponent = useProjectStore.getState().createEmptyComponent({ x: 300, y: 0 })
    expect(secondComponent).toBe('component_2')
    expect(useProjectStore.getState().project.components.map((entry) => entry.name)).toEqual([
      '新组件 1',
      '新组件 2',
    ])
  })

  it('函数调用节点按模块与方法的英文标识递增命名', () => {
    const module = builtinFunctionModules.find((entry) => entry.id === 'builtin.module.pi')
    if (!module) {
      throw new Error('缺少内置 PI 模块')
    }
    const store = useProjectStore.getState()
    const first = store.addFunctionCallInstance(module, 'update', { x: 0, y: 0 })
    const second = store.addFunctionCallInstance(module, 'update', { x: 240, y: 0 })
    const getter = store.addFunctionCallInstance(module, 'get', { x: 480, y: 0 })
    expect(first).toBe('pi_update_1')
    expect(second).toBe('pi_update_2')
    expect(getter).toBe('pi_get_1')

    const blocks = useProjectStore.getState().project.blocks
    expect(blocks.map((block) => block.name)).toEqual([
      module.name + ' · 更新',
      module.name + ' · 更新 2',
      module.name + ' · 读取状态 3',
    ])
  })

  it('函数对象模块使用英文 snake_case 标识', () => {
    const empty = createEmptyFunctionModule()
    expect(empty.id).toMatch(/^function_\d+$/)
    expect(empty.name).toBe('新函数对象')
    const created = createFunctionModuleFromSource(
      'my_filter',
      `function init() { this.y = 0 }
function update(u) { this.y = u; return { y: this.y } }
function get() { return { y: this.y } }
module.exports = { init, update, get }`,
    )
    expect(created.id).toBe('my_filter_1')
  })

  it('validateProject 对非英文元素 id 给出建议警告而不阻塞编译', () => {
    const project = createEmptyProject('中文 ID')
    project.blocks.push({
      id: '增益',
      type: 'constant',
      name: '增益',
      position: { x: 0, y: 0 },
      params: { value: 1 },
      constexpr: true,
    })
    project.components.push({
      id: '组件一',
      name: '组件一',
      description: '',
      inputs: [],
      outputs: [],
      params: [],
      blocks: [],
      connections: [],
    })
    const issues = validateProject(project)
    expect(
      issues.some(
        (issue) => issue.severity === 'warning' && issue.message.includes('块 id「增益」'),
      ),
    ).toBe(true)
    expect(
      issues.some(
        (issue) => issue.severity === 'warning' && issue.message.includes('组件 id「组件一」'),
      ),
    ).toBe(true)
    expect(issues.filter((issue) => issue.severity === 'error')).toEqual([])
  })
})
