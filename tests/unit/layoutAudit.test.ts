import { describe, expect, it } from 'vitest'
import { builtinComponents } from '../../src/components/presets'
import { exampleObjects } from '../../src/examples/objects'
import { exampleProjects } from '../../src/examples/library'
import { auditComponentLayout } from '../../src/layout/audit'
import { auditCompositionReadability } from '../../src/layout/readability'

describe('组件布局与复杂度规范', () => {
  it('内置组件与示例对象的接口节点方向、重叠和间距符合规范', () => {
    for (const component of [...builtinComponents, ...exampleObjects]) {
      const issues = auditComponentLayout(component)
      expect(
        issues,
        `${component.name}: ${issues.map((issue) => issue.message).join('; ')}`,
      ).toEqual([])
    }
  })

  it('控制器组件使用语义化 r / y / out 接口（out 对齐模板 out 字段）', () => {
    const controllerIds = [
      'builtin.diansai-p',
      'builtin.diansai-pi',
      'builtin.diansai-pd',
      'builtin.diansai-pid',
      'builtin.diansai-pr',
      'builtin.diansai-qpr',
    ]
    for (const id of controllerIds) {
      const component = builtinComponents.find((entry) => entry.id === id)
      expect(component, id).toBeDefined()
      expect(
        component?.inputs.map((port) => port.id),
        id,
      ).toEqual(['r', 'y'])
      expect(
        component?.outputs.map((port) => port.id),
        id,
      ).toEqual(['out'])
    }
  })

  it('示例工程顶层控制组合满足复杂度上限', () => {
    for (const example of exampleProjects) {
      const project = example.create()
      const issues = auditCompositionReadability(
        `示例「${project.meta.name}」`,
        project.blocks,
        project.connections,
      )
      expect(issues, `${example.name}: ${issues.map((issue) => issue.message).join('; ')}`).toEqual(
        [],
      )
    }
  })
})
