import { describe, expect, it } from 'vitest'
import { createVcmExample } from '../../src/examples/vcmProject'
import {
  createEmptyProject,
  decodeProject,
  encodeProject,
  ProjectFormatError,
  projectSchema,
} from '../../src/schema/project'
import { hasErrors, validateProject } from '../../src/schema/validate'

describe('工程数据模型', () => {
  it('空工程可以通过 zod 校验', () => {
    const project = createEmptyProject('测试工程')
    expect(projectSchema.safeParse(project).success).toBe(true)
  })

  it('编码与解码保持往返一致', () => {
    const project = createVcmExample()
    const decoded = decodeProject(encodeProject(project))
    expect(decoded.blocks).toHaveLength(project.blocks.length)
    expect(decoded.connections).toHaveLength(project.connections.length)
    expect(decoded.components).toHaveLength(project.components.length)
    expect(decoded.global).toEqual(project.global)
  })

  it('旧 clamp 块迁移为饱和，常量源固定写入 constexpr', () => {
    const project = createEmptyProject()
    const base = {
      name: 'block',
      position: { x: 0, y: 0 },
      trigger: { period: 1, offset: 0, priority: 0 },
    }
    project.blocks = [
      { ...base, id: 'clamp', type: 'clamp', params: {} },
      { ...base, id: 'constant', type: 'constant', params: { value: 2 } },
    ]
    const decoded = decodeProject(JSON.stringify(project))
    expect(decoded.blocks.find((block) => block.id === 'clamp')?.type).toBe('saturation')
    expect(decoded.blocks.find((block) => block.id === 'constant')?.constexpr).toBe(true)

    const encoded = JSON.parse(encodeProject(decoded)) as {
      blocks: { id: string; constexpr?: boolean }[]
    }
    expect(encoded.blocks.find((block) => block.id === 'constant')?.constexpr).toBe(true)
  })

  it('拒绝未知版本与非法 offset', () => {
    const project = createEmptyProject()
    expect(() => decodeProject(JSON.stringify({ ...project, version: 2 }))).toThrow(
      ProjectFormatError,
    )
    const invalid = {
      ...project,
      blocks: [
        {
          id: 'b1',
          type: 'gain',
          name: '增益',
          position: { x: 0, y: 0 },
          params: { k: 1 },
          trigger: { period: 2, offset: 2, priority: 0 },
        },
      ],
    }
    expect(() => decodeProject(JSON.stringify(invalid))).toThrow(ProjectFormatError)
  })

  it('VCM 示例工程没有校验错误', () => {
    const issues = validateProject(createVcmExample())
    expect(hasErrors(issues)).toBe(false)
  })

  it('检测未连接必需输入与重复目标端口', () => {
    const project = createVcmExample()
    project.connections = project.connections.filter(
      (connection) =>
        !(connection.to.blockId === 'pi-voltage' && connection.to.port === 'y') &&
        connection.id !== 'c-il-qpr',
    )
    const issues = validateProject(project)
    expect(issues.some((issue) => issue.message.includes('必需输入 y 未连接'))).toBe(true)
    expect(hasErrors(issues)).toBe(true)
  })

  it('检测重复变量名', () => {
    const project = createEmptyProject()
    const block = {
      type: 'variable',
      position: { x: 0, y: 0 },
      params: { initial: 0 },
      trigger: { period: 1, offset: 0, priority: 0 },
    }
    project.blocks = [
      { ...block, id: 'v1', name: '同名变量' },
      { ...block, id: 'v2', name: '同名变量' },
    ]
    const issues = validateProject(project)
    expect(issues.some((issue) => issue.message.includes('变量名'))).toBe(true)
  })
})

describe('旧工程兼容', () => {
  it('缺少 components 字段的 v1 工程自动补空数组', () => {
    const project = createEmptyProject('旧工程')
    const raw = { ...project } as Record<string, unknown>
    delete raw.components
    const decoded = decodeProject(JSON.stringify(raw))
    expect(decoded.components).toEqual([])
  })
})

describe('组件参数兼容', () => {
  it('旧工程中组件实例的数值字符串会自动转换', () => {
    const project = createEmptyProject('旧组件参数')
    project.components = [
      {
        id: 'comp-test',
        name: '测试组件',
        description: '',
        inputs: [],
        outputs: [],
        params: [{ id: 'p1', label: '增益', kind: 'number', defaultValue: 0, step: 0.1 }],
        blocks: [],
        connections: [],
      },
    ]
    project.blocks = [
      {
        id: 'inst',
        type: 'component',
        name: '测试组件 1',
        position: { x: 0, y: 0 },
        params: { componentId: 'comp-test', p1: '0.5' },
        trigger: { period: 1, offset: 0, priority: 0 },
      },
    ]
    const decoded = decodeProject(JSON.stringify(project))
    expect(decoded.blocks[0].params.p1).toBe(0.5)
    expect(hasErrors(validateProject(decoded))).toBe(false)
  })
})
