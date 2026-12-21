import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { blockDefinitions } from '../../src/blocks/catalog'
import { hydrateBuiltinProject } from '../../src/components/hydrate'
import { builtinComponents } from '../../src/components/presets'
import { builtinFunctionModules } from '../../src/functions/builtinModules'
import { compileProject } from '../../src/engine/compile'
import { evaluateProject } from '../../src/engine/testbench'
import { auditProjectLayout } from '../../src/layout/audit'
import { decodeProject } from '../../src/schema/project'
import { validateProject } from '../../src/schema/validate'

const skillDir = fileURLToPath(new URL('../../docs/skills/loopsong-project', import.meta.url))
const skillEntry = readFileSync(join(skillDir, 'SKILL.md'), 'utf8')

function collectMarkdown(dir: string): Array<{ file: string; content: string }> {
  const entries: Array<{ file: string; content: string }> = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const fullPath = join(dir, entry.name)
    if (entry.isDirectory()) {
      entries.push(...collectMarkdown(fullPath))
    } else if (entry.name.endsWith('.md')) {
      entries.push({ file: fullPath, content: readFileSync(fullPath, 'utf8') })
    }
  }
  return entries
}

const skillFiles = collectMarkdown(skillDir)
const guide = skillFiles.map((entry) => entry.content).join('\n\n')
const jsonFences = [...guide.matchAll(/```json\r?\n([\s\S]*?)```/g)].map((match) => match[1])

describe('AI 工程 Skill 规范', () => {
  it('SKILL.md 导航覆盖全部 reference 文件，且 docs/skills/README.md 列出全部 reference 文件', () => {
    const referencesDir = join(skillDir, 'references')
    const referenceFiles = collectMarkdown(referencesDir)
      .map((entry) => relative(referencesDir, entry.file).split(sep).join('/'))
      .sort()
    expect(referenceFiles.length).toBeGreaterThanOrEqual(15)
    for (const file of referenceFiles) {
      expect(skillEntry).toContain(`references/${file}`)
    }
    const skillsReadme = readFileSync(
      fileURLToPath(new URL('../../docs/skills/README.md', import.meta.url)),
      'utf8',
    )
    for (const file of referenceFiles) {
      expect(skillsReadme).toContain(`references/${file}`)
    }
  })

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

  it('Skill 文档覆盖顺序连线、严判 / 松判与 check order 检查流程', () => {
    expect(guide).toContain('orderPolicy')
    expect(guide).toContain('orderEdges')
    expect(guide).toContain('check order')
    expect(guide).toContain('--policy strict')
    expect(guide).toContain('order-ambiguous')
    const orderProjects = jsonFences
      .map((fence) => JSON.parse(fence) as { version?: unknown; orderPolicy?: unknown; orderEdges?: unknown })
      .filter((value) => value && value.version === 1 && value.orderPolicy === 'strict')
    expect(orderProjects.length).toBeGreaterThanOrEqual(1)
    expect(orderProjects.every((value) => Array.isArray(value.orderEdges))).toBe(true)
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

  it('Skill 示例工程可导入、校验、编译、通过布局审计与自身 testbench', () => {
    const examplesDir = join(skillDir, 'examples')
    const exampleFiles = existsSync(examplesDir)
      ? readdirSync(examplesDir).filter((file) => file.endsWith('.json'))
      : []
    expect(exampleFiles.length).toBeGreaterThanOrEqual(4)
    for (const file of exampleFiles) {
      const raw = readFileSync(join(examplesDir, file), 'utf8')
      const hydrated = hydrateBuiltinProject(decodeProject(raw))
      const issues = validateProject(hydrated)
      expect(
        issues.filter((issue) => issue.severity === 'error'),
        file,
      ).toEqual([])
      const { simulation, issues: compileIssues } = compileProject(hydrated)
      expect(
        compileIssues.filter((issue) => issue.severity === 'error'),
        file,
      ).toEqual([])
      expect(simulation, file).not.toBeNull()
      expect(auditProjectLayout(hydrated), file).toEqual([])
      if (hydrated.testbench) {
        const result = evaluateProject(hydrated, hydrated.testbench)
        expect(result.passed, `${file}: ${JSON.stringify(result.violations)}`).toBe(true)
      }
    }
  })
})
