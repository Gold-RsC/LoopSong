/** 命令层：结构化查询（--describe-block / --list-* / query function）与布局审计。 */
import { resolve } from 'node:path'
import { getBlockDefinition } from '../../blocks/catalog'
import type { RuntimeBlock } from '../../engine/runtime'
import { auditProjectLayout, formatLayoutIssue } from '../../layout/audit'
import type { Project } from '../../schema/project'
import { emitQueryResult } from '../io/files'
import type { CliOptions } from '../options/types'
import {
  buildFunctionCatalog,
  buildFunctionDetail,
  printFunctionListHuman,
} from '../shared/functions'
import { buildSignalListPayload, listSignals } from '../shared/signals'

export function runDescribeBlock(describeBlock: string, options: CliOptions): number {
  const definition = getBlockDefinition(describeBlock)
  if (!definition) {
    console.error(`未知元件类型：${describeBlock}`)
    return 1
  }
  if (!emitQueryResult({ block: definition }, options)) {
    return 1
  }
  return 0
}

export function runListFunctions(project: Project | undefined, options: CliOptions): number {
  const payload = { functions: buildFunctionCatalog(project) }
  if (!emitQueryResult(payload, options, printFunctionListHuman)) {
    return 1
  }
  return 0
}

export function runDescribeFunction(
  project: Project | undefined,
  functionId: string,
  options: CliOptions,
): number {
  const detail = buildFunctionDetail(project, functionId)
  if (!detail) {
    console.error(`未知函数对象模块：${functionId}`)
    return 1
  }
  if (!emitQueryResult({ function: detail }, options)) {
    return 1
  }
  return 0
}

export function runListSignals(
  project: Project,
  simulationBlocks: RuntimeBlock[],
  options: CliOptions,
): number {
  if (options.jsonPath || options.quiet) {
    const payload = buildSignalListPayload(project, simulationBlocks)
    if (!emitQueryResult(payload, options)) {
      return 1
    }
    return 0
  }
  listSignals(simulationBlocks)
  return 0
}

export function runAuditLayout(project: Project, options: CliOptions): number {
  const layoutIssues = auditProjectLayout(project)
  const ok = layoutIssues.length === 0
  if (options.jsonPath) {
    if (
      !emitQueryResult({ project: resolve(options.projectPath), ok, issues: layoutIssues }, options)
    ) {
      return 1
    }
    return ok ? 0 : 1
  }
  if (ok) {
    if (!options.quiet) {
      console.log('布局检查通过：没有重叠、间距过小或接口方向问题。')
    }
    return 0
  }
  for (const issue of layoutIssues) {
    console.log(formatLayoutIssue(issue))
  }
  console.error(`布局检查失败：${layoutIssues.length} 个问题`)
  return 1
}
