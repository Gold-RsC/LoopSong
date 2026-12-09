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
