import { beforeEach, describe, expect, it } from 'vitest'
import type { FunctionDefinition } from '../../src/functions/types'
import { createEmptyProject, decodeProject } from '../../src/schema/project'
import { useProjectStore } from '../../src/store/projectStore'

describe('工程状态与撤销重做', () => {
  beforeEach(() => {
    useProjectStore.getState().loadProject(createEmptyProject('测试'))
  })

  it('添加元件后可撤销与重做', () => {
    const store = useProjectStore.getState()
    const id = store.addBlock('gain', { x: 10, y: 20 })
    expect(id).toBeTruthy()
    expect(useProjectStore.getState().project.blocks).toHaveLength(1)

    useProjectStore.getState().undo()
    expect(useProjectStore.getState().project.blocks).toHaveLength(0)

    useProjectStore.getState().redo()
    expect(useProjectStore.getState().project.blocks).toHaveLength(1)
  })

  it('删除元件同时删除相关连线', () => {
    const store = useProjectStore.getState()
    const source = store.addBlock('gain', { x: 0, y: 0 })
    const target = store.addBlock('scope', { x: 200, y: 0 })
    if (!source || !target) {
      throw new Error('创建元件失败')
    }
    useProjectStore.getState().addConnection({
      id: 'c1',
      from: { blockId: source, port: 'y' },
      to: { blockId: target, port: 'ch1' },
    })
    expect(useProjectStore.getState().project.connections).toHaveLength(1)

    useProjectStore.getState().removeBlocks([target])
    expect(useProjectStore.getState().project.blocks).toHaveLength(1)
    expect(useProjectStore.getState().project.connections).toHaveLength(0)
  })

  it('连续编辑合并为一次撤销', () => {
    const store = useProjectStore.getState()
    const id = store.addBlock('gain', { x: 0, y: 0 })
    if (!id) {
      throw new Error('创建元件失败')
    }

    useProjectStore.getState().beginEdit()
    useProjectStore.getState().updateBlockParams(id, { k: 2 })
    useProjectStore.getState().updateBlockParams(id, { k: 3 })
    useProjectStore.getState().updateBlockParams(id, { k: 4 })
    useProjectStore.getState().endEdit()

    expect(useProjectStore.getState().project.blocks[0].params.k).toBe(4)
    useProjectStore.getState().undo()
    const block = useProjectStore.getState().project.blocks[0]
    expect(block.params.k).toBe(1)
  })

  it('至少保留 50 步撤销历史', () => {
    for (let index = 0; index < 60; index += 1) {
      useProjectStore.getState().addBlock('gain', { x: index, y: 0 })
    }
    expect(useProjectStore.getState().project.blocks).toHaveLength(60)
    for (let index = 0; index < 60; index += 1) {
      useProjectStore.getState().undo()
    }
    expect(useProjectStore.getState().project.blocks).toHaveLength(0)
    for (let index = 0; index < 60; index += 1) {
      useProjectStore.getState().redo()
    }
    expect(useProjectStore.getState().project.blocks).toHaveLength(60)
  })

  it('函数定义更新同步到已放置实例并可撤销', () => {
    const definition: FunctionDefinition = {
      id: 'fn-store',
      name: '存储函数',
      description: '',
      inputs: [],
      outputs: [{ id: 'y', label: 'y' }],
      params: [],
      implementation: 'module.exports = { update() { return { y: 1 } } }',
      bindings: { update: 'update' },
    }
    const blockId = useProjectStore
      .getState()
      .addFunctionInstance(definition.id, { x: 0, y: 0 }, definition)
    if (!blockId) {
      throw new Error('创建函数实例失败')
    }
    const updated: FunctionDefinition = {
      ...structuredClone(definition),
      name: '存储函数 v2',
      params: [{ id: 'k', label: 'K', kind: 'number', defaultValue: 3 }],
      implementation: 'module.exports = { update() { return { y: 2 } } }',
    }
    expect(useProjectStore.getState().syncFunctionDefinition(updated)).toBe(1)
    const block = useProjectStore.getState().project.blocks[0]
    expect(block.params.k).toBe(3)
    expect((block.params.functionDefinition as FunctionDefinition).implementation).toContain(
      'return { y: 2 }',
    )

    useProjectStore.getState().undo()
    const restored = useProjectStore.getState().project.blocks[0]
    expect(restored.params.k).toBeUndefined()
    expect((restored.params.functionDefinition as FunctionDefinition).implementation).toContain(
      'return { y: 1 }',
    )
  })

  it('复制元件生成独立参数副本', () => {
    const store = useProjectStore.getState()
    const id = store.addBlock('sum', { x: 0, y: 0 })
    if (!id) {
      throw new Error('创建元件失败')
    }
    const copyIds = useProjectStore.getState().duplicateBlocks([id])
    const blocks = useProjectStore.getState().project.blocks
    expect(blocks).toHaveLength(2)
    expect(blocks[1].id).toBe(copyIds[0])
    expect(blocks[1].position).not.toEqual(blocks[0].position)
  })

  it('全选元件并复制多选内部连线', () => {
    const store = useProjectStore.getState()
    const source = store.addBlock('gain', { x: 0, y: 0 })
    const target = store.addBlock('scope', { x: 200, y: 0 })
    if (!source || !target) {
      throw new Error('创建元件失败')
    }
    useProjectStore.getState().addConnection({
      id: 'c1',
      from: { blockId: source, port: 'y' },
      to: { blockId: target, port: 'ch1' },
    })
    useProjectStore.getState().selectAllBlocks()
    expect(useProjectStore.getState().selectedBlockIds).toHaveLength(2)

    const copies = useProjectStore.getState().duplicateBlocks([source, target])
    expect(copies).toHaveLength(2)
    expect(useProjectStore.getState().project.blocks).toHaveLength(4)
    expect(useProjectStore.getState().project.connections).toHaveLength(2)
    expect(useProjectStore.getState().selectedBlockIds).toEqual(copies)
  })
  it('选中组件时自动布局只排布该组件内部，不移动当前画布其他节点', () => {
    const raw = {
      version: 1,
      meta: {
        name: '组件自动布局测试',
        createdAt: '2026-12-20T00:00:00.000Z',
        updatedAt: '2026-12-20T00:00:00.000Z',
      },
      global: { tickRate: 1000, mode: 'realtime' },
      components: [
        {
          id: 'ctrl',
          name: '控制器',
          description: '',
          inputs: [{ id: 'x', label: '输入 x' }],
          outputs: [{ id: 'y', label: '输出 y' }],
          params: [],
          blocks: [
            {
              id: 'in_x',
              type: 'componentInput',
              name: '输入 x',
              position: { x: 0, y: 0 },
              params: { portId: 'x' },
            },
            {
              id: 'gain',
              type: 'gain',
              name: '增益',
              position: { x: 0, y: 0 },
              params: { k: 2 },
            },
            {
              id: 'out_y',
              type: 'componentOutput',
              name: '输出 y',
              position: { x: 0, y: 0 },
              params: { portId: 'y' },
            },
          ],
          connections: [
            { id: 'c1', from: { blockId: 'in_x', port: 'y' }, to: { blockId: 'gain', port: 'u' } },
            { id: 'c2', from: { blockId: 'gain', port: 'y' }, to: { blockId: 'out_y', port: 'u' } },
          ],
        },
      ],
      blocks: [
        {
          id: 'src',
          type: 'constant',
          name: '输入',
          position: { x: 123, y: 456 },
          params: { value: 1 },
          constexpr: true,
        },
        {
          id: 'ctrl_1',
          type: 'component',
          name: '控制器',
          position: { x: 700, y: 800 },
          params: { componentId: 'ctrl' },
        },
      ],
      connections: [],
    }
    useProjectStore.getState().loadProject(decodeProject(JSON.stringify(raw)))
    useProjectStore.getState().selectBlock('ctrl_1')
    useProjectStore.getState().autoLayout()
    const project = useProjectStore.getState().project
    expect(project.blocks.find((block) => block.id === 'src')?.position).toEqual({ x: 123, y: 456 })
    expect(project.blocks.find((block) => block.id === 'ctrl_1')?.position).toEqual({
      x: 700,
      y: 800,
    })
    const component = project.components.find((entry) => entry.id === 'ctrl')
    expect(component).toBeTruthy()
    const positions = component!.blocks.map((block) => `${block.position.x},${block.position.y}`)
    expect(new Set(positions).size).toBe(component!.blocks.length)
    expect(component!.blocks.find((block) => block.id === 'in_x')!.position.x).toBeLessThan(
      component!.blocks.find((block) => block.id === 'gain')!.position.x,
    )
    expect(component!.blocks.find((block) => block.id === 'gain')!.position.x).toBeLessThan(
      component!.blocks.find((block) => block.id === 'out_y')!.position.x,
    )
  })

  it('选中扁平框内嵌套组件时只排布嵌套组件定义内部', () => {
    const raw = {
      version: 1,
      meta: {
        name: '嵌套组件自动布局测试',
        createdAt: '2026-12-20T00:00:00.000Z',
        updatedAt: '2026-12-20T00:00:00.000Z',
      },
      global: { tickRate: 1000, mode: 'realtime' },
      flatMode: true,
      components: [
        {
          id: 'inner',
          name: '内层',
          description: '',
          inputs: [{ id: 'x', label: '输入 x' }],
          outputs: [{ id: 'y', label: '输出 y' }],
          params: [],
          blocks: [
            {
              id: 'in_x',
              type: 'componentInput',
              name: '输入 x',
              position: { x: 0, y: 0 },
              params: { portId: 'x' },
            },
            {
              id: 'gain',
              type: 'gain',
              name: '内增益',
              position: { x: 0, y: 0 },
              params: { k: 2 },
            },
            {
              id: 'out_y',
              type: 'componentOutput',
              name: '输出 y',
              position: { x: 0, y: 0 },
              params: { portId: 'y' },
            },
          ],
          connections: [
            { id: 'c1', from: { blockId: 'in_x', port: 'y' }, to: { blockId: 'gain', port: 'u' } },
            { id: 'c2', from: { blockId: 'gain', port: 'y' }, to: { blockId: 'out_y', port: 'u' } },
          ],
        },
        {
          id: 'outer',
          name: '外层',
          description: '',
          inputs: [{ id: 'x', label: '输入 x' }],
          outputs: [{ id: 'y', label: '输出 y' }],
          params: [],
          blocks: [
            {
              id: 'in_x',
              type: 'componentInput',
              name: '输入 x',
              position: { x: 0, y: 0 },
              params: { portId: 'x' },
            },
            {
              id: 'inner_1',
              type: 'component',
              name: '内层',
              position: { x: 0, y: 0 },
              params: { componentId: 'inner' },
            },
            {
              id: 'out_y',
              type: 'componentOutput',
              name: '输出 y',
              position: { x: 0, y: 0 },
              params: { portId: 'y' },
            },
          ],
          connections: [
            {
              id: 'c1',
              from: { blockId: 'in_x', port: 'y' },
              to: { blockId: 'inner_1', port: 'x' },
            },
            {
              id: 'c2',
              from: { blockId: 'inner_1', port: 'y' },
              to: { blockId: 'out_y', port: 'u' },
            },
          ],
        },
      ],
      blocks: [
        {
          id: 'outer_1',
          type: 'component',
          name: '外层',
          position: { x: 900, y: 1000 },
          params: { componentId: 'outer' },
        },
      ],
      connections: [],
    }
    useProjectStore.getState().loadProject(decodeProject(JSON.stringify(raw)))
    useProjectStore.getState().selectBlock('outer_1::inner_1')
    useProjectStore.getState().autoLayout()
    const project = useProjectStore.getState().project
    expect(project.blocks.find((block) => block.id === 'outer_1')?.position).toEqual({
      x: 900,
      y: 1000,
    })
    const outer = project.components.find((entry) => entry.id === 'outer')!
    expect(outer.blocks.every((block) => block.position.x === 0 && block.position.y === 0)).toBe(
      true,
    )
    const inner = project.components.find((entry) => entry.id === 'inner')!
    expect(inner.blocks.find((block) => block.id === 'in_x')!.position.x).toBeLessThan(
      inner.blocks.find((block) => block.id === 'gain')!.position.x,
    )
    expect(inner.blocks.find((block) => block.id === 'gain')!.position.x).toBeLessThan(
      inner.blocks.find((block) => block.id === 'out_y')!.position.x,
    )
  })

  it('autoLayoutAll 从各组件内部到最外层顶层画布递归排布全部节点', () => {
    const raw = {
      version: 1,
      meta: {
        name: '全体自动布局测试',
        createdAt: '2026-12-21T00:00:00.000Z',
        updatedAt: '2026-12-21T00:00:00.000Z',
      },
      global: { tickRate: 1000, mode: 'realtime' },
      flatMode: true,
      components: [
        {
          id: 'inner',
          name: '内层',
          description: '',
          inputs: [],
          outputs: [],
          params: [],
          blocks: [
            { id: 'inner-a', type: 'gain', name: '内层 A', position: { x: 0, y: 0 }, params: { k: 2 }, inputValues: { u: 1 } },
            { id: 'inner-b', type: 'gain', name: '内层 B', position: { x: 0, y: 0 }, params: { k: 3 }, inputValues: { u: 1 } },
          ],
          connections: [],
        },
        {
          id: 'outer',
          name: '外层',
          description: '',
          inputs: [],
          outputs: [],
          params: [],
          blocks: [
            { id: 'outer-inner', type: 'component', name: '内层实例', position: { x: 0, y: 0 }, params: { componentId: 'inner' } },
            { id: 'outer-gain', type: 'gain', name: '外层增益', position: { x: 0, y: 0 }, params: { k: 4 }, inputValues: { u: 1 } },
          ],
          connections: [],
        },
      ],
      blocks: [
        { id: 'outer-1', type: 'component', name: '外层实例', position: { x: 0, y: 0 }, params: { componentId: 'outer' } },
        { id: 'top-gain', type: 'gain', name: '顶层增益', position: { x: 0, y: 0 }, params: { k: 5 }, inputValues: { u: 1 } },
      ],
      connections: [],
    }
    useProjectStore.getState().loadProject(decodeProject(JSON.stringify(raw)))
    useProjectStore.getState().autoLayoutAll()
    const project = useProjectStore.getState().project
    const inner = project.components.find((entry) => entry.id === 'inner')!
    const outer = project.components.find((entry) => entry.id === 'outer')!
    const innerA = inner.blocks.find((block) => block.id === 'inner-a')!.position
    const innerB = inner.blocks.find((block) => block.id === 'inner-b')!.position
    expect(`${innerA.x},${innerA.y}`).not.toBe(`${innerB.x},${innerB.y}`)
    const outerInner = outer.blocks.find((block) => block.id === 'outer-inner')!.position
    const outerGain = outer.blocks.find((block) => block.id === 'outer-gain')!.position
    expect(`${outerInner.x},${outerInner.y}`).not.toBe(`${outerGain.x},${outerGain.y}`)
    const topOuter = project.blocks.find((block) => block.id === 'outer-1')!.position
    const topGain = project.blocks.find((block) => block.id === 'top-gain')!.position
    expect(`${topOuter.x},${topOuter.y}`).not.toBe(`${topGain.x},${topGain.y}`)
  })

})
