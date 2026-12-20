/** IO 层：评估结果 Markdown 报告生成。 */
import type {
  EvaluationResult,
  MetricResult,
  MetricViolation,
  ScenarioEvaluationResult,
} from '../../engine/testbench'
import { csvNumber } from './csv'

export interface EvaluationReportInput {
  projectPath: string
  projectName: string
  tickRate: number
  result: EvaluationResult
}

function escapeCell(value: string): string {
  return value.replace(/\r?\n/g, '<br>').replace(/\|/g, '\\|')
}

function formatNumber(value: number | null | undefined, unit?: string): string {
  if (value === null || value === undefined) {
    return '—'
  }
  return `${csvNumber(value)}${unit ? ` ${unit}` : ''}`
}

function formatBounds(metric: MetricResult): string {
  const bounds: string[] = []
  if (metric.min !== undefined) bounds.push(`≥ ${csvNumber(metric.min)}`)
  if (metric.max !== undefined) bounds.push(`≤ ${csvNumber(metric.max)}`)
  return bounds.join('，') || '—'
}

function metricRow(metric: MetricResult): string {
  return `| ${escapeCell(metric.id)} | ${escapeCell(metric.type)} | ${escapeCell(metric.signal)} | ${escapeCell(formatNumber(metric.value, metric.unit))} | ${escapeCell(formatBounds(metric))} | ${metric.passed ? '✓' : '✗'} | ${escapeCell(formatNumber(metric.weight))} | ${escapeCell(metric.note ?? '')} |`
}

function crossMetricRow(metric: MetricResult): string {
  return `| ${escapeCell(metric.id)} | ${escapeCell(metric.type)} | ${escapeCell(metric.scenarioA ?? '')} vs ${escapeCell(metric.scenarioB ?? '')} | ${escapeCell(formatNumber(metric.value, metric.unit))} | ${escapeCell(formatBounds(metric))} | ${metric.passed ? '✓' : '✗'} | ${escapeCell(formatNumber(metric.weight))} | ${escapeCell(metric.note ?? '')} |`
}

function violationRow(violation: MetricViolation): string {
  const scenario = violation.scenarioId ?? 'cross'
  const bound = violation.bound === null ? '—' : formatNumber(violation.bound)
  const excess = violation.excess === null ? '—' : formatNumber(violation.excess)
  return `| ${escapeCell(scenario)} | ${escapeCell(violation.metricId)} | ${escapeCell(violation.limit)} | ${escapeCell(bound)} | ${escapeCell(formatNumber(violation.value))} | ${escapeCell(excess)} | ${escapeCell(violation.reason ?? '')} |`
}

function scenarioSection(scenario: ScenarioEvaluationResult): string[] {
  const lines: string[] = []
  const title = scenario.name ? `${scenario.id}（${scenario.name}）` : scenario.id
  lines.push(`## 工况：${title}`)
  lines.push('')
  lines.push(`- 结果：${scenario.passed ? '通过 ✓' : '未通过 ✗'}`)
  lines.push(`- 得分：${csvNumber(scenario.score)}`)
  lines.push(`- 运行：${scenario.ticks} ticks / ${csvNumber(scenario.time)} s`)
  if (scenario.error) {
    lines.push(
      `- 错误：${escapeCell(scenario.error)}${scenario.errorKind ? `（${scenario.errorKind}）` : ''}`,
    )
  }
  lines.push('')
  if (scenario.metrics.length > 0) {
    lines.push('| 指标 | 类型 | 信号 | 数值 | 合格范围 | 通过 | 权重 | 备注 |')
    lines.push('| ---- | ---- | ---- | ---- | -------- | ---- | ---- | ---- |')
    for (const metric of scenario.metrics) {
      lines.push(metricRow(metric))
    }
    lines.push('')
  }
  if (scenario.events.items.length > 0) {
    lines.push('### 事件时间线')
    lines.push('')
    lines.push('| 事件 | 来源 | 触发 | 生效 tick | 动作 | 触发条件 |')
    lines.push('| ---- | ---- | ---- | --------- | ---- | -------- |')
    for (const item of scenario.events.items) {
      const actions = item.actions
        .map((action) => `${action.path}=${JSON.stringify(action.value)}`)
        .join('; ')
      const condition = item.triggeredBy
        ? `after ${item.triggeredBy}`
        : item.condition
          ? `${item.condition.signal} = ${csvNumber(item.condition.value)}`
          : ''
      lines.push(
        `| ${escapeCell(item.id)} | ${escapeCell(item.source)} | ${escapeCell(item.triggerKind)} | ${item.effectiveTick} | ${escapeCell(actions)} | ${escapeCell(condition)} |`,
      )
    }
    lines.push('')
  }
  return lines
}

export function renderEvaluationReport(input: EvaluationReportInput): string {
  const { result } = input
  const lines: string[] = []
  lines.push(`# 评估报告：${result.name ?? input.projectName}`)
  lines.push('')
  lines.push(`- 工程：\`${escapeCell(input.projectPath)}\``)
  lines.push(`- 工程名称：${escapeCell(input.projectName)}`)
  lines.push(`- 测试台：${escapeCell(result.name ?? '—')}`)
  lines.push(`- 仿真节拍：${csvNumber(input.tickRate)} Hz`)
  lines.push(`- 结果：${result.passed ? '通过 ✓' : '未通过 ✗'}`)
  lines.push(`- 得分：${csvNumber(result.score)} / 100`)
  lines.push(`- 失败分类：${result.failureKind}`)
  if (result.violationExcess > 0) {
    lines.push(`- 超出量：${csvNumber(result.violationExcess)}`)
  }
  if (result.failureMessage) {
    lines.push(`- 失败原因：${escapeCell(result.failureMessage)}`)
  }
  lines.push('')

  if (result.warnings.length > 0) {
    lines.push('## 警告')
    lines.push('')
    for (const warning of result.warnings) {
      const owner = warning.metricId
        ? `[${warning.scenarioId ? `${warning.scenarioId}/` : ''}${warning.metricId}] `
        : ''
      lines.push(`- ${escapeCell(owner + warning.message)}`)
    }
    lines.push('')
  }

  if (result.errors.length > 0) {
    lines.push('## 错误')
    lines.push('')
    for (const error of result.errors) {
      lines.push(
        `- ${escapeCell(`${error.scenarioId ? `${error.scenarioId}: ` : ''}${error.kind}: ${error.message}`)}`,
      )
    }
    lines.push('')
  }

  if (result.scenarios.length > 0) {
    lines.push('## 工况汇总')
    lines.push('')
    lines.push('| 工况 | 名称 | 结果 | 得分 | 指标数 | 违例数 | 事件触发 |')
    lines.push('| ---- | ---- | ---- | ---- | ------ | ------ | -------- |')
    for (const scenario of result.scenarios) {
      lines.push(
        `| ${escapeCell(scenario.id)} | ${escapeCell(scenario.name ?? '')} | ${scenario.passed ? '✓' : '✗'} | ${csvNumber(scenario.score)} | ${scenario.metrics.length} | ${scenario.violations.length} | ${scenario.events.applied} / ${scenario.events.total} |`,
      )
    }
    lines.push('')
    for (const scenario of result.scenarios) {
      lines.push(...scenarioSection(scenario))
    }
  }

  if (result.crossMetrics.length > 0) {
    lines.push('## 跨工况指标')
    lines.push('')
    lines.push('| 指标 | 类型 | 工况 | 数值 | 合格范围 | 通过 | 权重 | 备注 |')
    lines.push('| ---- | ---- | ---- | ---- | -------- | ---- | ---- | ---- |')
    for (const metric of result.crossMetrics) {
      lines.push(crossMetricRow(metric))
    }
    lines.push('')
  }

  if (result.violations.length > 0) {
    lines.push('## 违例明细')
    lines.push('')
    lines.push('| 工况 | 指标 | 限制 | 边界 | 数值 | 超出量 | 原因 |')
    lines.push('| ---- | ---- | ---- | ---- | ---- | ------ | ---- |')
    for (const violation of result.violations) {
      lines.push(violationRow(violation))
    }
    lines.push('')
  }

  return `${lines.join('\n').trimEnd()}\n`
}
