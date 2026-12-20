/** 命令层：testbench 评估模式与配置错误输出。 */
import { resolve } from 'node:path'
import type { EventBatch } from '../../engine/events'
import { evaluateProject, TestbenchError, type EvaluationResult } from '../../engine/testbench'
import type { Project } from '../../schema/project'
import type { TestbenchConfig } from '../../schema/testbench'
import { csvNumber } from '../io/csv'
import { writeJsonFile } from '../io/files'
import type { CliOptions } from '../options/types'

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
    violations: [],
    errors: [{ kind: 'config', message }],
  }
  if (options.jsonPath) {
    writeJsonFile(options.jsonPath, payload)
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
  }
  if (options.jsonPath && !writeJsonFile(options.jsonPath, payload)) {
    return 1
  }
  if (options.quiet) {
    if (!options.jsonPath) {
      console.log(JSON.stringify(payload, null, 2))
    }
  } else {
    printEvaluation(result)
    if (options.jsonPath) {
      console.log(`JSON：${resolve(options.jsonPath)}`)
    }
  }
  if (result.failureKind === 'config') {
    return 2
  }
  if (result.failureKind === 'runtime') {
    return 3
  }
  return result.passed ? 0 : 1
}
