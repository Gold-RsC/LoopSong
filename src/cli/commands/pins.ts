/** 命令层：check pins 空引脚检查（未连接输入 / 未使用输出）。 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { hydrateBuiltinProject } from '../../components/hydrate'
import { decodeProject, ProjectFormatError, type Project } from '../../schema/project'
import { auditProjectPins, formatPinIssue, type PinAuditResult } from '../../schema/pins'
import { emitQueryResult } from '../io/files'
import { applyOverrides } from '../options/overrides'
import type { CliOptions } from '../options/types'

const EMPTY_SUMMARY: PinAuditResult['summary'] = {
  total: 0,
  errors: 0,
  warnings: 0,
  unconnectedInputs: 0,
  unconnectedOutputs: 0,
}

function printHuman(payload: {
  ok: boolean
  summary: PinAuditResult['summary']
  pins: PinAuditResult['pins']
  formatErrors?: string[]
}): void {
  if (payload.formatErrors && payload.formatErrors.length > 0) {
    for (const error of payload.formatErrors) {
      console.error(error)
    }
    return
  }
  if (payload.pins.length === 0) {
    console.log('空引脚检查通过：没有未连接 / 未使用的引脚。')
    return
  }
  for (const pin of payload.pins) {
    console.log(formatPinIssue(pin))
  }
  const summary = payload.summary
  console.error(
    `空引脚检查：${summary.errors} 个错误（必需输入缺失），${summary.warnings} 个提醒（可选输入未连接 / 输出未使用）`,
  )
}

export function runPinCheckMode(options: CliOptions): number {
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
    const payload = {
      project: resolve(options.projectPath),
      name: null,
      ok: false,
      strict: options.strict,
      formatErrors: [message],
      summary: EMPTY_SUMMARY,
      pins: [],
    }
    if (!emitQueryResult(payload, options, () => printHuman(payload))) {
      return 1
    }
    return 1
  }

  const result = auditProjectPins(project, { strict: options.strict })
  const payload = {
    project: resolve(options.projectPath),
    name: project.meta.name,
    ok: result.ok,
    strict: options.strict,
    summary: result.summary,
    pins: result.pins,
  }
  if (!emitQueryResult(payload, options, () => printHuman(payload))) {
    return 1
  }
  return result.ok ? 0 : 1
}
