/** 参数层：--sweep 语法解析与扫描组合展开。 */
import { parseOverrideValue } from './overrides'
import { CliUsageError } from './usage'

export interface SweepAxis {
  path: string
  values: unknown[]
}

export const MAX_SWEEP_CANDIDATES = 5000

const RANGE_PATTERN =
  /^(-?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?)\.\.(-?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?)(?::(-?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?))?$/

function roundNumber(value: number): number {
  if (!Number.isFinite(value)) {
    return value
  }
  return Number(value.toPrecision(12))
}

function parseNumberRange(startRaw: string, endRaw: string, stepRaw: string | undefined): number[] {
  const start = Number(startRaw)
  const end = Number(endRaw)
  const step = stepRaw === undefined ? 1 : Number(stepRaw)
  if (!Number.isFinite(start) || !Number.isFinite(end)) {
    throw new CliUsageError(`--sweep 范围端点必须是有限数值：${startRaw}..${endRaw}`)
  }
  if (!Number.isFinite(step) || step <= 0) {
    throw new CliUsageError(`--sweep 范围步长必须大于 0：${stepRaw ?? '1'}`)
  }
  if (start > end) {
    throw new CliUsageError(`--sweep 范围起点不能大于终点：${startRaw}..${endRaw}`)
  }
  const count = Math.floor((end - start) / step + 1e-9) + 1
  if (count > MAX_SWEEP_CANDIDATES) {
    throw new CliUsageError(
      `--sweep 单个范围生成 ${count} 个取值，超过上限 ${MAX_SWEEP_CANDIDATES}`,
    )
  }
  const values: number[] = []
  for (let index = 0; index < count; index += 1) {
    values.push(roundNumber(start + index * step))
  }
  return values
}

export function parseSweepSpec(spec: string): SweepAxis {
  const equals = spec.indexOf('=')
  if (equals <= 0 || equals === spec.length - 1) {
    throw new CliUsageError(`--sweep 格式应为 path=值列表或 path=起..止:步长：${spec}`)
  }
  const path = spec.slice(0, equals).trim()
  const rawValues = spec.slice(equals + 1).trim()
  if (!path || !rawValues) {
    throw new CliUsageError(`--sweep 格式应为 path=值列表或 path=起..止:步长：${spec}`)
  }

  if (rawValues.startsWith('[')) {
    let parsed: unknown
    try {
      parsed = JSON.parse(rawValues)
    } catch {
      throw new CliUsageError(`--sweep 列表 JSON 无法解析：${spec}`)
    }
    if (!Array.isArray(parsed) || parsed.length === 0) {
      throw new CliUsageError(`--sweep 列表必须是非空数组：${spec}`)
    }
    return { path, values: parsed }
  }

  const rangeMatch = RANGE_PATTERN.exec(rawValues)
  if (rangeMatch) {
    return {
      path,
      values: parseNumberRange(rangeMatch[1], rangeMatch[2], rangeMatch[3]),
    }
  }

  const tokens = rawValues.split(',').map((token) => token.trim())
  if (tokens.some((token) => token === '')) {
    throw new CliUsageError(`--sweep 值列表中存在空项：${spec}`)
  }
  return { path, values: tokens.map((token) => parseOverrideValue(token)) }
}

export function expandSweepAssignments(axes: SweepAxis[]): Array<Record<string, unknown>> {
  if (axes.length === 0) {
    return []
  }
  const seen = new Set<string>()
  for (const axis of axes) {
    if (seen.has(axis.path)) {
      throw new CliUsageError(`--sweep 重复扫描同一路径：${axis.path}`)
    }
    seen.add(axis.path)
  }
  let total = 1
  for (const axis of axes) {
    total *= axis.values.length
    if (total > MAX_SWEEP_CANDIDATES) {
      throw new CliUsageError(
        `--sweep 参数组合数量超过上限 ${MAX_SWEEP_CANDIDATES}，请缩小扫描范围`,
      )
    }
  }
  let combinations: Array<Record<string, unknown>> = [{}]
  for (const axis of axes) {
    const next: Array<Record<string, unknown>> = []
    for (const combination of combinations) {
      for (const value of axis.values) {
        next.push({ ...combination, [axis.path]: value })
      }
    }
    combinations = next
  }
  return combinations
}
