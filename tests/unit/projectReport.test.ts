import { describe, expect, it } from 'vitest'
import { createEmptyProject } from '../../src/schema/project'
import { buildProjectReport, sanitizeFileName } from '../../src/store/persistence'

describe('Markdown 工程报告', () => {
  it('汇总工程基本信息、元件、连线、示波器与组件', () => {
    const project = createEmptyProject('逆变器|测试')
    project.global.tickRate = 10000
    project.global.mode = 'max'
    project.blocks.push(
      {
        id: 'b1',
        type: 'gain',
        name: '增益 A',
        position: { x: 0, y: 0 },
        params: { k: 2 },
        trigger: { period: 1, offset: 0, priority: 0 },
      },
      {
        id: 'b2',
        type: 'scope',
        name: '主示波器',
        position: { x: 200, y: 0 },
        params: { bufferSize: 1000, timeWindow: 0.02, triggerMode: 'auto' },
        trigger: { period: 1, offset: 0, priority: 0 },
      },
    )
    project.connections.push({
      id: 'c1',
      from: { blockId: 'b1', port: 'y' },
      to: { blockId: 'b2', port: 'ch1' },
    })
    project.components.push({
      id: 'comp-1',
      name: '测试组件',
      description: '示例说明',
      inputs: [{ id: 'in', label: '输入' }],
      outputs: [{ id: 'out', label: '输出' }],
      params: [{ id: 'gain', label: '增益', kind: 'number', defaultValue: 1 }],
      blocks: [],
      connections: [],
    })

    const report = buildProjectReport(project)
    expect(report).toContain('# 逆变器|测试 · 工程报告')
    expect(report).toContain('| 仿真节拍 | 10000 tick/s |')
    expect(report).toContain('| 运行模式 | 尽快 |')
    expect(report).toContain('| 顶层元件 | 2 |')
    expect(report).toContain('增益 A')
    expect(report).toContain('增益 A.y → 主示波器.ch1')
    expect(report).toContain('## 示波器配置')
    expect(report).toContain('"timeWindow": 0.02')
    expect(report).toContain('### 测试组件 (`comp-1`)')
    expect(report).toContain('示例说明')
    expect(sanitizeFileName('a/b:c')).toBe('a_b_c')
  })
})
