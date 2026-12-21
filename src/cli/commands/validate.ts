/** 命令层：--validate 工程格式 / 语义 / 编译 / 布局校验。 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { hydrateBuiltinProject } from '../../components/hydrate'
import { compileProject } from '../../engine/compile'
import { auditProjectLayout } from '../../layout/audit'
import { auditProjectOrder } from '../../schema/orderPolicy'
import { decodeProject, ProjectFormatError, type Project } from '../../schema/project'
import { emitQueryResult } from '../io/files'
import type { CliOptions } from '../options/types'
import { applyOverrides } from '../options/overrides'

export function runValidateMode(options: CliOptions): number {
  let project: Project | null = null
  let formatErrors: string[] = []
  try {
    const text = readFileSync(resolve(options.projectPath), 'utf8')
    project = hydrateBuiltinProject(decodeProject(text))
    applyOverrides(project, options.overrides)
  } catch (error) {
    if (error instanceof ProjectFormatError) {
      formatErrors = error.issues
    } else {
      formatErrors = [error instanceof Error ? error.message : String(error)]
    }
  }
  if (!project) {
    const payload = {
      project: resolve(options.projectPath),
      name: null,
      ok: false,
      formatErrors,
      issues: [],
      compile: { ok: false, simulation: false, issues: [] },
      ...(options.auditLayout ? { layout: { ok: false, issues: [] } } : {}),
    }
    if (!emitQueryResult(payload, options)) {
      return 1
    }
    return 1
  }

  const { simulation, issues } = compileProject(project)
  const orderResult = auditProjectOrder(project)
  const errorIssues = issues.filter((issue) => issue.severity === 'error')
  const compileOk = simulation !== null && errorIssues.length === 0
  let layout: { ok: boolean; issues: unknown[] } | undefined
  let layoutOk = true
  if (options.auditLayout) {
    const layoutIssues = auditProjectLayout(project)
    layoutOk = layoutIssues.length === 0
    layout = { ok: layoutOk, issues: layoutIssues }
  }
  const ok = formatErrors.length === 0 && compileOk && layoutOk
  const payload = {
    project: resolve(options.projectPath),
    name: project.meta.name,
    ok,
    formatErrors,
    issues,
    compile: {
      ok: compileOk,
      simulation: simulation !== null,
      issues,
    },
    ...(layout ? { layout } : {}),
    order: {
      policy: orderResult.policy,
      ok: orderResult.ok,
      issues: orderResult.issues,
    },
    signals: Object.keys(project.signals ?? {}).length,
    testbench: project.testbench ? true : false,
  }
  if (!emitQueryResult(payload, options)) {
    return 1
  }
  return ok ? 0 : 1
}
