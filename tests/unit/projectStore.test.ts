import { beforeEach, describe, expect, it } from 'vitest'
import { createEmptyProject } from '../../src/schema/project'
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
})
