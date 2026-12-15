import { beforeEach, describe, expect, it } from 'vitest'
import { compileProject } from '../../src/engine/compile'
import { createEmptyProject } from '../../src/schema/project'
import { builtinComponents } from '../../src/components/presets'
import { hasErrors, validateProject } from '../../src/schema/validate'
import { useProjectStore } from '../../src/store/projectStore'

describe('组件工程操作', () => {
  beforeEach(() => {
    useProjectStore.getState().loadProject(createEmptyProject('组件测试'))
  })

  it('从选区创建组件并保留外部连线', () => {
    const store = useProjectStore.getState()
    const variable = store.addBlock('variable', { x: 0, y: 0 })
    const gain = store.addBlock('gain', { x: 160, y: 0 })
    const scope = store.addBlock('scope', { x: 360, y: 0 })
    if (!variable || !gain || !scope) {
      throw new Error('创建元件失败')
    }
    useProjectStore.getState().updateBlockParams(variable, { initial: 2 })
    useProjectStore.getState().updateBlockParams(gain, { k: 3 })
    useProjectStore.getState().addConnection({
      id: 'c1',
      from: { blockId: variable, port: 'v' },
      to: { blockId: gain, port: 'u' },
    })
    useProjectStore.getState().addConnection({
      id: 'c2',
      from: { blockId: gain, port: 'y' },
      to: { blockId: scope, port: 'ch1' },
    })
    useProjectStore.getState().selectBlocks([variable, gain])

    const result = useProjectStore.getState().createComponentFromSelection()
    expect(result.ok).toBe(true)
    const project = useProjectStore.getState().project
    expect(project.components).toHaveLength(1)
    expect(project.blocks).toHaveLength(2)
    expect(project.blocks.some((block) => block.type === 'component')).toBe(true)
    expect(project.connections).toHaveLength(1)
    expect(useProjectStore.getState().editStack).toHaveLength(1)

    useProjectStore.getState().exitComponentEditor()
    expect(hasErrors(validateProject(project))).toBe(false)
    const { simulation } = compileProject(project)
    expect(simulation).not.toBeNull()
    if (!simulation) {
      return
    }
    simulation.advance(1)
    expect(simulation.getScopeFrames()[0].channels[0].data[0]).toBeCloseTo(6)
  })
})

describe('嵌套组件依赖', () => {
  it('添加正弦分析器时自动把 SOGI 依赖放入工程', () => {
    const source = builtinComponents.find(
      (component) => component.id === 'builtin.diansai-sin-analyzer',
    )
    expect(source).toBeDefined()
    if (!source) {
      return
    }
    useProjectStore.getState().loadProject(createEmptyProject('嵌套依赖'))
    const id = useProjectStore.getState().addComponentInstance(source.id, { x: 0, y: 0 }, source)
    expect(id).not.toBeNull()
    if (!id) {
      return
    }
    const variable = useProjectStore.getState().addBlock('variable', { x: -180, y: 0 })
    if (!variable) {
      throw new Error('创建输入失败')
    }
    useProjectStore.getState().addConnection({
      id: 'dep-in',
      from: { blockId: variable, port: 'v' },
      to: { blockId: id, port: 'in1' },
    })
    const project = useProjectStore.getState().project
    expect(project.components.map((component) => component.id)).toEqual(
      expect.arrayContaining(['builtin.diansai-sin-analyzer', 'builtin.diansai-sogi']),
    )
    expect(hasErrors(validateProject(project))).toBe(false)
  })
})

describe('内置组件空定义修复', () => {
  it('进入空的内置组件定义时从内置预设恢复内部图', () => {
    const source = builtinComponents.find((component) => component.id === 'builtin.diansai-pi')
    expect(source).toBeDefined()
    if (!source) {
      return
    }
    const project = createEmptyProject('空组件')
    project.components = [
      {
        ...structuredClone(source),
        blocks: [],
        connections: [],
      },
    ]
    useProjectStore.getState().loadProject(project)
    useProjectStore.getState().enterComponent(source.id)
    const repaired = useProjectStore
      .getState()
      .project.components.find((component) => component.id === source.id)
    expect(repaired?.blocks.length).toBeGreaterThan(0)
    expect(repaired?.connections.length).toBeGreaterThan(0)
  })
})

describe('删除组件定义', () => {
  it('未使用的组件定义可以直接删除', () => {
    const source = builtinComponents.find((component) => component.id === 'builtin.diansai-pi')
    if (!source) {
      throw new Error('缺少预设')
    }
    const project = createEmptyProject('删除组件')
    project.components = [structuredClone(source)]
    useProjectStore.getState().loadProject(project)
    const result = useProjectStore.getState().removeComponentDefinition(source.id)
    expect(result).toEqual({ removed: true })
    expect(useProjectStore.getState().project.components).toHaveLength(0)
  })

  it('正在被实例使用的组件定义不会被删除', () => {
    const source = builtinComponents.find((component) => component.id === 'builtin.diansai-pi')
    if (!source) {
      throw new Error('缺少预设')
    }
    const project = createEmptyProject('使用组件')
    project.components = [structuredClone(source)]
    project.blocks = [
      {
        id: 'inst',
        type: 'component',
        name: 'PI',
        position: { x: 0, y: 0 },
        params: { componentId: source.id },
      },
    ]
    useProjectStore.getState().loadProject(project)
    const result = useProjectStore.getState().removeComponentDefinition(source.id)
    expect(result).toEqual({ removed: false, reason: 'used' })
    expect(useProjectStore.getState().project.components).toHaveLength(1)
  })
})

describe('空白组件', () => {
  it('新建空白组件后可添加接口、参数与内部块', () => {
    const componentId = useProjectStore.getState().createEmptyComponent({ x: 120, y: 80 })
    expect(componentId).toBeTruthy()
    if (!componentId) {
      return
    }
    let project = useProjectStore.getState().project
    const component = project.components.find((entry) => entry.id === componentId)
    expect(component).toBeDefined()
    expect(component?.blocks).toHaveLength(0)
    expect(component?.inputs).toHaveLength(0)
    expect(useProjectStore.getState().editStack).toEqual([componentId])
    expect(project.blocks.some((block) => block.params.componentId === componentId)).toBe(true)

    useProjectStore.getState().addComponentPort(componentId, 'input')
    useProjectStore.getState().addComponentPort(componentId, 'output')
    useProjectStore.getState().addComponentParam(componentId)
    project = useProjectStore.getState().project
    const updated = project.components.find((entry) => entry.id === componentId)
    expect(updated?.inputs).toHaveLength(1)
    expect(updated?.outputs).toHaveLength(1)
    expect(updated?.params).toHaveLength(1)
    expect(updated?.blocks).toHaveLength(3)
  })
})

describe('元件级触发体', () => {
  beforeEach(() => {
    useProjectStore.getState().loadProject(createEmptyProject('触发体测试'))
  })

  it('任意元件接上触发输入后原位按电平门控执行，无需改接数据线', () => {
    const store = useProjectStore.getState()
    const inst = store.addBlock('integrator', { x: 240, y: 120 })
    const value = store.addBlock('constant', { x: 0, y: 60 })
    const gate = store.addBlock('constant', { x: 0, y: 200 })
    const trig = store.addBlock('triggerOut', { x: 120, y: 200 })
    if (!inst || !value || !gate || !trig) {
      throw new Error('创建元件失败')
    }
    useProjectStore.getState().updateBlockParams(value, { value: 1 })
    useProjectStore.getState().updateBlockParams(gate, { value: 0 })
    useProjectStore.getState().updateBlockParams(trig, { mode: 'level' })
    useProjectStore.getState().addConnection({
      id: 'c1',
      from: { blockId: value, port: 'v' },
      to: { blockId: inst, port: 'u' },
    })
    useProjectStore.getState().addConnection({
      id: 'c0',
      from: { blockId: gate, port: 'v' },
      to: { blockId: trig, port: 'u' },
    })
    useProjectStore.getState().addConnection({
      id: 'c2',
      from: { blockId: trig, port: 'trig' },
      to: { blockId: inst, port: '__trigger' },
    })
    const project = useProjectStore.getState().project
    expect(hasErrors(validateProject(project))).toBe(false)
    const { simulation } = compileProject(project)
    if (!simulation) {
      throw new Error('编译失败')
    }
    const dt = 1 / project.global.tickRate
    simulation.advance(3)
    expect(outputOfSim(simulation, inst)).toBe(0)
    simulation.updateParams(gate, { value: 1 })
    simulation.advance(2)
    expect(outputOfSim(simulation, inst)).toBeCloseTo(2 * dt, 9)
    simulation.updateParams(gate, { value: 0 })
    simulation.advance(2)
    expect(outputOfSim(simulation, inst)).toBeCloseTo(2 * dt, 9)
    simulation.updateParams(gate, { value: 1 })
    simulation.advance(1)
    expect(outputOfSim(simulation, inst)).toBeCloseTo(3 * dt, 9)
  })
})

function outputOfSim(
  simulation: ReturnType<typeof compileProject>['simulation'],
  id: string,
): number {
  const target = simulation?.blocks.find((entry) => entry.id === id)
  return target?.outputValues[0] ?? 0
}
