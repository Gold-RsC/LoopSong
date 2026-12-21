/** 命令层：check order 执行顺序与严判 / 松判检查。 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { hydrateBuiltinProject } from '../../components/hydrate'
import { applyOverrides } from '../options/overrides'
import { auditProjectOrder, type OrderAuditIssue } from '../../schema/orderPolicy'
import { decodeProject, ProjectFormatError, type Project } from '../../schema/project'
import { emitQueryResult } from '../io/files'
import type { CliOptions } from '../options/types'

interface OrderCheckPayload {
  project: string
  name: string | null
  policy: 'loose' | 'strict'
  policySource: 'project' | 'cli'
  ok: boolean
  graphs: Array<{
    scope: 'project' | 'component'
    componentId: string | null
    name: string
    unique: boolean
    phases: Array<{
      phase: 'constexpr' | 'scheduled'
      nodes: string[]
      unique: boolean
      order: string[]
      ambiguities: Array<{ ready: string[]; message: string }>
    }>
  }>
  orderEdges: Array<{ id: string; from: string; to: string }>
  issues: OrderAuditIssue[]
  formatErrors?: string[]
}

function printIssue(issue: OrderAuditIssue): void {
  const level = issue.severity === 'error' ? '错误' : '提醒'
  console.log(`[${level}] ${issue.message}`)
}

function printHuman(payload: OrderCheckPayload): void {
  if (payload.formatErrors && payload.formatErrors.length > 0) {
    for (const error of payload.formatErrors) {
      console.error(error)
    }
    return
  }
  for (const issue of payload.issues) {
    printIssue(issue)
  }
  if (payload.ok) {
    console.log(
      payload.policy === 'strict'
        ? '执行顺序检查通过（严判：所有检查图均具备唯一拓扑序）。'
        : '执行顺序检查通过（松判：未要求唯一拓扑序）。',
    )
  } else {
    console.error(
      `执行顺序检查失败（${payload.policy === 'strict' ? '严判' : '松判'}）：${payload.issues.filter((issue) => issue.severity === 'error').length} 个错误`,
    )
  }
}

export function runOrderCheckMode(options: CliOptions): number {
  let project: Project
  try {
    const text = readFileSync(resolve(options.projectPath), 'utf8')
    project = hydrateBuiltinProject(decodeProject(text))
    applyOverrides(project, options.overrides)
  } catch (error) {
    const message =
      error instanceof ProjectFormatError
        ? `工程格式错误：${error.issues.join('；')}`
        : `读取工程失败：${error instanceof Error ? error.message : String(error)}`
    const policy = options.orderPolicyOverride ?? 'loose'
    const payload: OrderCheckPayload = {
      project: resolve(options.projectPath),
      name: null,
      policy,
      policySource: options.orderPolicyOverride ? 'cli' : 'project',
      ok: false,
      graphs: [],
      orderEdges: [],
      issues: [],
      formatErrors: [message],
    }
    if (!emitQueryResult(payload, options, () => printHuman(payload))) {
      return 1
    }
    return 1
  }

  const policyOverride = options.orderPolicyOverride
  const result = auditProjectOrder(project, { policy: policyOverride })
  const payload: OrderCheckPayload = {
    project: resolve(options.projectPath),
    name: project.meta.name,
    policy: result.policy,
    policySource: policyOverride ? 'cli' : 'project',
    ok: result.ok,
    graphs: result.graphs.map((graph) => ({
      scope: graph.scope,
      componentId: graph.componentId,
      name: graph.name,
      unique: graph.unique,
      phases: graph.phases.map((phase) => ({
        phase: phase.phase,
        nodes: phase.nodes,
        unique: phase.unique,
        order: phase.order,
        ambiguities: phase.ambiguities,
      })),
    })),
    orderEdges: project.orderEdges ?? [],
    issues: result.issues,
  }
  if (!emitQueryResult(payload, options, () => printHuman(payload))) {
    return 1
  }
  return result.ok ? 0 : 1
}
