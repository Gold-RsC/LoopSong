import { afterEach, describe, expect, it, vi } from 'vitest'
import { createEmptyProject, decodeProject, encodeProject } from '../../src/schema/project'
import { initializeFileStore, useFileStore } from '../../src/store/fileStore'
import {
  assertValidProjectFile,
  projectSignature,
  MAX_PROJECT_FILE_BYTES,
} from '../../src/store/persistence'
import { useProjectStore } from '../../src/store/projectStore'
import { useTutorialStore } from '../../src/store/tutorialStore'

function sampleProject() {
  const project = createEmptyProject('签名测试')
  project.blocks.push({
    id: 'b1',
    type: 'gain',
    name: '增益',
    position: { x: 10, y: 20 },
    params: { k: 2 },
  })
  return project
}

describe('工程文件序列化与脏标记签名', () => {
  it('projectSignature 忽略 updatedAt，对内容变化敏感', () => {
    const project = sampleProject()
    const baseline = projectSignature(project)
    const touched = structuredClone(project)
    touched.meta.updatedAt = '2099-01-01T00:00:00.000Z'
    expect(projectSignature(touched)).toBe(baseline)

    const renamed = structuredClone(project)
    renamed.meta.name = '新名称'
    expect(projectSignature(renamed)).not.toBe(baseline)

    const moved = structuredClone(project)
    moved.blocks[0]!.position.x = 99
    expect(projectSignature(moved)).not.toBe(baseline)

    const paramChanged = structuredClone(project)
    paramChanged.blocks[0]!.params.k = 3
    expect(projectSignature(paramChanged)).not.toBe(baseline)
  })

  it('encodeProject 使用指定 updatedAt，decodeProject 兼容 UTF-8 BOM 与首尾空白', () => {
    const project = sampleProject()
    const timestamp = '2026-12-17T08:00:00.000Z'
    const encoded = encodeProject(project, timestamp)
    expect(JSON.parse(encoded).meta.updatedAt).toBe(timestamp)
    const decoded = decodeProject(`\uFEFF  ${encoded}\n`)
    expect(decoded.meta.name).toBe('签名测试')
    expect(decoded.blocks[0]?.params.k).toBe(2)
  })

  it('工程文件校验拒绝非 JSON 与超过大小限制的文件', () => {
    expect(() => assertValidProjectFile({ name: 'project.txt', size: 100 })).toThrow(
      '仅支持打开 .json 工程文件',
    )
    expect(() =>
      assertValidProjectFile({ name: 'huge.json', size: MAX_PROJECT_FILE_BYTES + 1 }),
    ).toThrow('超过 20 MB')
    expect(() =>
      assertValidProjectFile({ name: 'ok.json', size: MAX_PROJECT_FILE_BYTES }),
    ).not.toThrow()
  })
})

describe('文件会话脏标记', () => {
  let cleanup: (() => void) | null = null

  afterEach(() => {
    cleanup?.()
    cleanup = null
    vi.useRealTimers()
  })

  it('载入工程为干净，编辑变脏，撤销回已保存内容恢复干净', async () => {
    cleanup = initializeFileStore()
    const loaded = useFileStore.getState().loadProjectAs(sampleProject(), {
      source: 'file',
      fileName: 'demo.json',
      clean: true,
    })
    expect(useFileStore.getState().saveStatus).toBe('clean')
    expect(useFileStore.getState().fileName).toBe('demo.json')
    expect(loaded.blocks).toHaveLength(1)

    useProjectStore.getState().updateBlockName('b1', '改名')
    expect(useFileStore.getState().saveStatus).toBe('dirty')
    await new Promise((resolve) => setTimeout(resolve, 160))
    expect(useFileStore.getState().saveStatus).toBe('dirty')

    useProjectStore.getState().undo()
    await new Promise((resolve) => setTimeout(resolve, 180))
    expect(useFileStore.getState().saveStatus).toBe('clean')
  })

  it('教程会话会暂存原工程并在关闭教程后恢复', () => {
    cleanup = initializeFileStore()
    const original = sampleProject()
    useFileStore.getState().loadProjectAs(original, {
      source: 'file',
      fileName: 'origin.json',
      clean: true,
    })
    useTutorialStore.getState().openTutorial()
    useFileStore.getState().beginTutorialSession()
    const lesson = sampleProject()
    lesson.meta.name = '教程演示'
    lesson.blocks = lesson.blocks.slice(0, 1)
    useFileStore.getState().loadProjectAs(lesson, { source: 'tutorial', clean: true })
    expect(useProjectStore.getState().project.meta.name).toBe('教程演示')
    expect(useFileStore.getState().source).toBe('tutorial')

    useTutorialStore.getState().closeTutorial()
    const restored = useFileStore.getState().restoreTutorialReturn()
    expect(restored?.meta.name).toBe('签名测试')
    expect(useProjectStore.getState().project.blocks).toHaveLength(1)
    expect(useFileStore.getState().source).toBe('file')
    expect(useFileStore.getState().fileName).toBe('origin.json')
  })

  it('示例与教程工程载入后保持干净，不继承之前的本地文件绑定', () => {
    useFileStore.setState({
      source: 'file',
      fileName: 'old.json',
      bound: true,
      saveStatus: 'clean',
    })
    useFileStore.getState().loadProjectAs(sampleProject(), {
      source: 'example',
      clean: true,
    })
    const state = useFileStore.getState()
    expect(state.saveStatus).toBe('clean')
    expect(state.source).toBe('example')
    expect(state.fileName).toBeNull()
    expect(state.bound).toBe(false)
  })
})
