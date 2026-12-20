/** 共享层：评估结果 baseline 读取与回归对比。 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { EvaluationResult, MetricResult } from '../../engine/testbench'

interface BaselineMetricSnapshot {
  id: string
  type?: string
  value: number | null
  passed: boolean
}

export interface BaselineSnapshot {
  name?: string
  score?: number
  metrics: Map<string, BaselineMetricSnapshot>
}

export interface BaselineRegression {
  key: string
  scenarioId?: string
  metricId: string
  type?: string
  reason: 'pass-to-fail' | 'value-lost'
  baselineValue: number | null
  currentValue: number | null
  baselinePassed: boolean
  currentPassed: boolean
}

export interface BaselineValueChange {
  key: string
  scenarioId?: string
  metricId: string
  baselineValue: number
  currentValue: number
  delta: number
}

export interface BaselineComparison {
  ok: boolean
  compared: number
  regressions: BaselineRegression[]
  missing: string[]
  added: string[]
  changed: BaselineValueChange[]
  scoreDelta?: number
}

function scenarioKey(scenarioId: string, metricId: string): string {
  return `${scenarioId}:${metricId}`
}

function crossKey(metricId: string): string {
  return `cross:${metricId}`
}

function loadMetricSnapshot(raw: unknown, context: string): BaselineMetricSnapshot {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new Error(`${context} 不是对象`)
  }
  const entry = raw as Record<string, unknown>
  if (typeof entry.id !== 'string' || entry.id.length === 0) {
    throw new Error(`${context} 缺少字符串 id`)
  }
  if (typeof entry.passed !== 'boolean') {
    throw new Error(`${context}（${entry.id}）缺少布尔 passed`)
  }
  const value = entry.value
  if (value !== null && (typeof value !== 'number' || !Number.isFinite(value))) {
    throw new Error(`${context}（${entry.id}）的 value 必须是有限数值或 null`)
  }
  return {
    id: entry.id,
    ...(typeof entry.type === 'string' ? { type: entry.type } : {}),
    value,
    passed: entry.passed,
  }
}

export function loadBaselineFile(path: string): BaselineSnapshot {
  let text: string
  try {
    text = readFileSync(resolve(path), 'utf8')
  } catch (error) {
    throw new Error(
      `读取 baseline 文件失败：${error instanceof Error ? error.message : String(error)}`,
      { cause: error },
    )
  }
  let raw: unknown
  try {
    raw = JSON.parse(text) as unknown
  } catch (error) {
    throw new Error(
      `baseline 文件不是合法的 JSON：${error instanceof Error ? error.message : String(error)}`,
      { cause: error },
    )
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new Error('baseline 文件顶层必须是评估结果 JSON 对象')
  }
  const data = raw as Record<string, unknown>
  if (!Array.isArray(data.scenarios) && !Array.isArray(data.crossMetrics)) {
    throw new Error('baseline 文件缺少 scenarios 或 crossMetrics 数组')
  }
  const metrics = new Map<string, BaselineMetricSnapshot>()
  if (Array.isArray(data.scenarios)) {
    data.scenarios.forEach((scenario, scenarioIndex) => {
      if (typeof scenario !== 'object' || scenario === null || Array.isArray(scenario)) {
        throw new Error(`baseline 文件 scenarios[${scenarioIndex}] 不是对象`)
      }
      const scenarioRecord = scenario as Record<string, unknown>
      if (typeof scenarioRecord.id !== 'string' || scenarioRecord.id.length === 0) {
        throw new Error(`baseline 文件 scenarios[${scenarioIndex}] 缺少字符串 id`)
      }
      const scenarioMetrics = scenarioRecord.metrics ?? []
      if (!Array.isArray(scenarioMetrics)) {
        throw new Error(`baseline 文件工况 ${scenarioRecord.id} 的 metrics 必须是数组`)
      }
      scenarioMetrics.forEach((rawMetric, metricIndex) => {
        const metric = loadMetricSnapshot(
          rawMetric,
          `baseline 文件 scenarios[${scenarioIndex}].metrics[${metricIndex}]`,
        )
        metrics.set(scenarioKey(scenarioRecord.id as string, metric.id), metric)
      })
    })
  }
  if (Array.isArray(data.crossMetrics)) {
    data.crossMetrics.forEach((rawMetric, metricIndex) => {
      const metric = loadMetricSnapshot(rawMetric, `baseline 文件 crossMetrics[${metricIndex}]`)
      metrics.set(crossKey(metric.id), metric)
    })
  }
  return {
    ...(typeof data.name === 'string' ? { name: data.name } : {}),
    ...(typeof data.score === 'number' && Number.isFinite(data.score) ? { score: data.score } : {}),
    metrics,
  }
}

export function compareWithBaseline(
  current: EvaluationResult,
  baseline: BaselineSnapshot,
  tolerance?: number,
): BaselineComparison {
  const currentMetrics = new Map<
    string,
    { scenarioId?: string; metricId: string; metric: MetricResult }
  >()
  for (const scenario of current.scenarios) {
    for (const metric of scenario.metrics) {
      currentMetrics.set(scenarioKey(scenario.id, metric.id), {
        scenarioId: scenario.id,
        metricId: metric.id,
        metric,
      })
    }
  }
  for (const metric of current.crossMetrics) {
    currentMetrics.set(crossKey(metric.id), { metricId: metric.id, metric })
  }

  let compared = 0
  const regressions: BaselineRegression[] = []
  const changed: BaselineValueChange[] = []
  const added: string[] = []
  for (const [key, entry] of currentMetrics) {
    const previous = baseline.metrics.get(key)
    if (!previous) {
      added.push(key)
      continue
    }
    compared += 1
    const currentValue = entry.metric.value
    const currentPassed = entry.metric.passed
    let reason: BaselineRegression['reason'] | undefined
    if (previous.passed && !currentPassed) {
      reason = 'pass-to-fail'
    } else if (previous.value !== null && currentValue === null) {
      reason = 'value-lost'
    }
    if (reason) {
      regressions.push({
        key,
        ...(entry.scenarioId ? { scenarioId: entry.scenarioId } : {}),
        metricId: entry.metricId,
        ...(entry.metric.type ? { type: entry.metric.type } : {}),
        reason,
        baselineValue: previous.value,
        currentValue,
        baselinePassed: previous.passed,
        currentPassed,
      })
    }
    if (
      tolerance !== undefined &&
      previous.value !== null &&
      currentValue !== null &&
      Math.abs(currentValue - previous.value) > tolerance
    ) {
      changed.push({
        key,
        ...(entry.scenarioId ? { scenarioId: entry.scenarioId } : {}),
        metricId: entry.metricId,
        baselineValue: previous.value,
        currentValue,
        delta: currentValue - previous.value,
      })
    }
  }
  const missing = [...baseline.metrics.keys()].filter((key) => !currentMetrics.has(key)).sort()
  added.sort()
  return {
    ok: regressions.length === 0 && changed.length === 0,
    compared,
    regressions,
    missing,
    added,
    changed,
    ...(baseline.score !== undefined ? { scoreDelta: current.score - baseline.score } : {}),
  }
}
