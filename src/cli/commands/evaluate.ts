/** 命令层：testbench 评估模式、基线回归对比、Markdown 报告与配置错误输出。 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import type { EventBatch } from '../../engine/events'
import { evaluateProject, TestbenchError, type EvaluationResult } from '../../engine/testbench'
import type { Project } from '../../schema/project'
import type { TestbenchConfig } from '../../schema/testbench'
import { csvNumber } from '../io/csv'
import { writeJsonFile } from '../io/files'
import { renderEvaluationReport } from '../io/report'
import type { CliOptions } from '../options/types'
import {
  compareWithBaseline,
  loadBaselineFile,
  type BaselineComparison,
  type BaselineSnapshot,
} from '../shared/baseline'

function printEvaluation(result: EvaluationResult): void {
  console.log(
    `评估${result.passed ? '通过' : '未通过'}：得分 ${result.score} / 100${
      result.violationExcess > 0 ? `，超出量=${csvNumber(result.violationExcess)}` : ''
    }${result.failureKind !== 'none' ? `（failureKind=${result.failureKind}）` : ''}`,
  )
  if (
    result.failureMessage &&
    (result.failureKind === 'config' || result.failureKind === 'runtime')
  ) {
    console.log(`失败原因：${result.failureMessage}`)
  }
  for (const scenario of result.scenarios) {
    const title = scenario.name ? `${scenario.id}（${scenario.name}）` : scenario.id
    if (scenario.error) {
      console.log(`工况 ${title}：运行失败 — ${scenario.error}`)
      continue
    }
    console.log(`工况 ${title}：${scenario.passed ? '通过' : '未通过'}，得分 ${scenario.score}`)
    for (const metric of scenario.metrics) {
      const value =
        metric.value === null
          ? '—'
          : `${csvNumber(metric.value)}${metric.unit ? ` ${metric.unit}` : ''}`
      const bounds: string[] = []
      if (metric.min !== undefined) bounds.push(`≥ ${csvNumber(metric.min)}`)
      if (metric.max !== undefined) bounds.push(`≤ ${csvNumber(metric.max)}`)
      const expectation = bounds.length > 0 ? `（${bounds.join('，')}）` : ''
      const note = metric.note ? `，${metric.note}` : ''
      console.log(`  ${metric.passed ? '✓' : '✗'} ${metric.id} = ${value}${expectation}${note}`)
    }
  }
  if (result.crossMetrics.length > 0) {
    console.log('跨工况指标：')
    for (const metric of result.crossMetrics) {
      const value =
        metric.value === null
          ? '—'
          : `${csvNumber(metric.value)}${metric.unit ? ` ${metric.unit}` : ''}`
      const bounds: string[] = []
      if (metric.min !== undefined) bounds.push(`≥ ${csvNumber(metric.min)}`)
      if (metric.max !== undefined) bounds.push(`≤ ${csvNumber(metric.max)}`)
      const expectation = bounds.length > 0 ? `（${bounds.join('，')}）` : ''
      const note = metric.note ? `，${metric.note}` : ''
      console.log(
        `  ${metric.passed ? '✓' : '✗'} ${metric.id} = ${value}${expectation}${note}（${metric.scenarioA} vs ${metric.scenarioB}）`,
      )
    }
  }
  for (const warning of result.warnings) {
    const owner = warning.metricId
      ? `[${warning.scenarioId ? `${warning.scenarioId}/` : ''}${warning.metricId}] `
      : ''
    console.log(`警告：${owner}${warning.message}`)
  }
}

function printBaseline(comparison: BaselineComparison): void {
  if (comparison.ok) {
    console.log(
      `回归对比通过：比较 ${comparison.compared} 项${
        comparison.changed.length > 0 ? `，${comparison.changed.length} 项变化超出容差` : ''
      }`,
    )
  } else {
    console.log(
      `回归对比未通过：比较 ${comparison.compared} 项，回归 ${comparison.regressions.length} 项${
        comparison.changed.length > 0 ? `，超出容差 ${comparison.changed.length} 项` : ''
      }`,
    )
  }
  for (const regression of comparison.regressions) {
    const change =
      regression.reason === 'pass-to-fail'
        ? '通过 → 未通过'
        : `数值丢失（${regression.baselineValue ?? '—'} → ${regression.currentValue ?? '—'}）`
    console.log(`  ✗ ${regression.key}：${change}`)
  }
  if (comparison.changed.length > 0) {
    console.log('  数值变化超出容差：')
    for (const change of comparison.changed) {
      console.log(
        `    ${change.key}：${csvNumber(change.baselineValue)} → ${csvNumber(change.currentValue)}（Δ ${csvNumber(change.delta)}）`,
      )
    }
  }
  if (comparison.missing.length > 0) {
    console.log(
      `  基线中但当前缺失（${comparison.missing.length}）：${comparison.missing.join(', ')}`,
    )
  }
  if (comparison.added.length > 0) {
    console.log(`  当前新增（${comparison.added.length}）：${comparison.added.join(', ')}`)
  }
}

function writeMarkdownReport(
  options: CliOptions,
  input: Parameters<typeof renderEvaluationReport>[0],
): boolean {
  if (!options.reportPath) {
    return true
  }
  try {
    mkdirSync(dirname(resolve(options.reportPath)), { recursive: true })
    writeFileSync(options.reportPath, renderEvaluationReport(input), 'utf8')
    return true
  } catch (error) {
    console.error(`写入报告失败：${error instanceof Error ? error.message : String(error)}`)
    return false
  }
}

export function emitEvaluationConfigError(
  payloadBase: { project: string; projectName: string },
  info: { name?: string; tickRate?: number },
  message: string,
  options: CliOptions,
): number {
  const payload = {
    ...payloadBase,
    name: info.name ?? payloadBase.projectName ?? '',
    tickRate: info.tickRate ?? 0,
    passed: false,
    failureKind: 'config',
    failureMessage: message,
    score: 0,
    violationExcess: 0,
    scenarios: [],
    crossMetrics: [],
    violations: [],
    errors: [{ kind: 'config', message }],
    warnings: [],
  }
  if (options.jsonPath) {
    writeJsonFile(options.jsonPath, payload)
  }
  if (options.reportPath) {
    writeMarkdownReport(options, {
      projectPath: resolve(options.projectPath),
      projectName: payloadBase.projectName || '',
      tickRate: info.tickRate ?? 0,
      result: {
        name: payload.name || undefined,
        passed: false,
        failureKind: 'config',
        failureMessage: message,
        score: 0,
        violationExcess: 0,
        scenarios: [],
        crossMetrics: [],
        violations: [],
        errors: [{ kind: 'config', message }],
        warnings: [],
      },
    })
  }
  if (options.quiet) {
    if (!options.jsonPath) {
      console.log(JSON.stringify(payload, null, 2))
    }
  } else if (options.jsonPath) {
    console.error(`JSON：${resolve(options.jsonPath)}`)
  }
  console.error(message)
  return 2
}

export function runEvaluateMode(
  project: Project,
  options: CliOptions,
  testbench: TestbenchConfig,
  payloadBase: { project: string; projectName: string },
  eventBatches: EventBatch[],
): number {
  let baseline: BaselineSnapshot | undefined
  if (options.baselinePath) {
    try {
      baseline = loadBaselineFile(options.baselinePath)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      return emitEvaluationConfigError(
        payloadBase,
        { name: testbench.name ?? project.meta.name, tickRate: project.global.tickRate },
        message,
        options,
      )
    }
  }

  let result: EvaluationResult
  try {
    result = evaluateProject(project, testbench, {
      ...(options.ticks !== undefined ? { ticks: options.ticks } : {}),
      ...(options.seconds !== undefined ? { seconds: options.seconds } : {}),
      events: eventBatches,
    })
  } catch (error) {
    const message =
      error instanceof TestbenchError || error instanceof Error ? error.message : String(error)
    return emitEvaluationConfigError(
      payloadBase,
      { name: testbench.name ?? project.meta.name, tickRate: project.global.tickRate },
      `评估失败：${message}`,
      options,
    )
  }
  const comparison = baseline
    ? compareWithBaseline(result, baseline, options.baselineTolerance)
    : undefined
  const payload = {
    ...payloadBase,
    name: result.name ?? project.meta.name,
    tickRate: project.global.tickRate,
    passed: result.passed,
    failureKind: result.failureKind,
    ...(result.failureMessage ? { failureMessage: result.failureMessage } : {}),
    score: result.score,
    violationExcess: result.violationExcess,
    scenarios: result.scenarios,
    crossMetrics: result.crossMetrics,
    violations: result.violations,
    errors: result.errors,
    warnings: result.warnings,
    ...(comparison ? { baseline: comparison } : {}),
  }
  if (options.jsonPath && !writeJsonFile(options.jsonPath, payload)) {
    return 1
  }
  if (options.reportPath) {
    const written = writeMarkdownReport(options, {
      projectPath: resolve(options.projectPath),
      projectName: project.meta.name,
      tickRate: project.global.tickRate,
      result,
    })
    if (!written) {
      return 1
    }
  }
  if (options.quiet) {
    if (!options.jsonPath) {
      console.log(JSON.stringify(payload, null, 2))
    }
  } else {
    printEvaluation(result)
    if (comparison) {
      printBaseline(comparison)
    }
    if (options.jsonPath) {
      console.log(`JSON：${resolve(options.jsonPath)}`)
    }
    if (options.reportPath) {
      console.log(`报告：${resolve(options.reportPath)}`)
    }
  }
  let code: number
  if (result.failureKind === 'config') {
    code = 2
  } else if (result.failureKind === 'runtime') {
    code = 3
  } else {
    code = result.passed ? 0 : 1
  }
  if (code === 0 && options.failOnRegression && comparison && !comparison.ok) {
    code = 1
  }
  return code
}
