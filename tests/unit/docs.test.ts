import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { blockDefinitions } from '../../src/blocks/catalog'
import { hydrateBuiltinProject } from '../../src/components/hydrate'
import { builtinComponents } from '../../src/components/presets'
import { builtinFunctionModules } from '../../src/functions/builtinModules'
import { compileProject } from '../../src/engine/compile'
import { decodeProject } from '../../src/schema/project'
import { validateProject } from '../../src/schema/validate'

const guide = readFileSync(
  new URL('../../docs/skills/loopsong-project/AI_PROJECT_GUIDE.md', import.meta.url),
  'utf8',
)
const jsonFences = [...guide.matchAll(/```json\r?\n([\s\S]*?)```/g)].map((match) => match[1])

describe('AI 工程指南', () => {
  it('所有 JSON 示例均可解析', () => {
    expect(jsonFences.length).toBeGreaterThanOrEqual(5)
    for (const fence of jsonFences) {
      expect(() => JSON.parse(fence)).not.toThrow()
    }
  })

  it('内置元件、组件与函数对象 id 均在指南中列出', () => {
    for (const definition of blockDefinitions) {
      expect(guide).toContain(`\`${definition.type}\``)
    }
    for (const component of builtinComponents) {
      expect(guide).toContain(`\`${component.id}\``)
    }
    for (const module of builtinFunctionModules) {
      expect(guide).toContain(`\`${module.id}\``)
    }
    expect(guide).toContain('内置能力优先使用函数库而非组件库')
  })

  it('完整工程示例可导入、校验并编译', () => {
    const projects = jsonFences
      .map((fence) => JSON.parse(fence) as { version?: unknown })
      .filter((value) => value && value.version === 1)
    expect(projects.length).toBeGreaterThanOrEqual(2)
    for (const raw of projects) {
      const hydrated = hydrateBuiltinProject(decodeProject(JSON.stringify(raw)))
      const issues = validateProject(hydrated)
      expect(issues.filter((issue) => issue.severity === 'error')).toEqual([])
      const { simulation, issues: compileIssues } = compileProject(hydrated)
      expect(compileIssues.filter((issue) => issue.severity === 'error')).toEqual([])
      expect(simulation).not.toBeNull()
    }
  })
})
