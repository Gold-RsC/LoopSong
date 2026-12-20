import type { Project } from '../schema/project'
import type {
  TestbenchConfig,
  TestbenchMetric,
  TestbenchMetricType,
  TestbenchScenario,
} from '../schema/testbench'
import { analyzeHarmonics, measureChannel } from '../scope/scopeAnalysis'
import { crossScenarioMetricTypes } from '../schema/testbench'
import { compileProject } from './compile'
import {
  EventConfigError,
  EventScheduler,
  type EventBatch,
  type EventExecutionSummary,
} from './events'
import { evaluateSeriesExpression, ExpressionError } from './expression'
import { applyOverrideValue, OverrideError } from './projectOverrides'
import type { RuntimeBlock } from './runtime'
import { resolveSignalSpec } from './signalAliases'
import { Simulation, SimulationError, type SimulationErrorDetails } from './simulation'

export class TestbenchError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'TestbenchError'
  }
}

export interface MetricResult {
  id: string
  type: TestbenchMetricType
  signal: string
  /** 若 signal 使用别名，这里给出解析后的运行时 id。 */
  resolvedSignal?: string
  reference?: string | number
  value: number | null
  unit?: string
  weight: number
  min?: number
  max?: number
  passed: boolean
  score: number
  /** 超出合格线的部分（原始单位）；通过时为 0，无法计算时为 null。 */
  excess: number | null
  note?: string
  /** 指标辅助信息：有效窗口、基波、谐波、功率分量等。 */
  details?: Record<string, unknown>
  /** 跨工况指标的两个工况及各自统计值。 */
  scenarioA?: string
  scenarioB?: string
  valueA?: number | null
  valueB?: number | null
}

export interface MetricViolation {
  scenarioId?: string
  metricId: string
  type: TestbenchMetricType
  signal: string
  value: number | null
  limit: 'min' | 'max' | 'value'
  bound: number | null
  excess: number | null
  reason?: string
  scenarioA?: string
  scenarioB?: string
}

export type FailureKind = 'none' | 'metric' | 'runtime' | 'config'
export type EvaluationErrorKind = 'config' | 'runtime'

export interface EvaluationError {
  scenarioId?: string
  kind: EvaluationErrorKind
  message: string
}

export interface ScenarioEvaluationResult {
  id: string
  name?: string
  ticks: number
  time: number
  tickRate: number
  passed: boolean
  score: number
  metrics: MetricResult[]
  violations: MetricViolation[]
  /** 本工况事件调度回执（无事件时 total/applied 为 0）。 */
  events: EventExecutionSummary
  error?: string
  errorKind?: EvaluationErrorKind
  runtimeError?: SimulationErrorDetails
}

export interface EvaluationWarning {
  scenarioId?: string
  metricId?: string
  message: string
}

export interface EvaluationResult {
  name?: string
  passed: boolean
  failureKind: FailureKind
  failureMessage?: string
  score: number
  violationExcess: number
  scenarios: ScenarioEvaluationResult[]
  /** 跨工况指标结果（按权重计入总分，结果中单列）。 */
  crossMetrics: MetricResult[]
  violations: MetricViolation[]
  errors: EvaluationError[]
  /** 非致命配置提示（例如测量窗口超出运行时长被截断）。 */
  warnings: EvaluationWarning[]
}

export interface EvaluateProjectOptions {
  /** 覆盖 testbench / 工况的运行 tick 数。 */
  ticks?: number
  /** 覆盖 testbench / 工况的运行秒数。 */
  seconds?: number
  /** CLI 传入的额外事件批次（内联 --at-* / --events 文件），每个工况都会应用。 */
  events?: EventBatch[]
}

const EMPTY_EVENT_SUMMARY: EventExecutionSummary = {
  total: 0,
  applied: 0,
  occurrences: 0,
  items: [],
}

interface RuntimeSignal {
  key: string
  block: RuntimeBlock
  portIndex: number
}

interface ScenarioSeries {
  times: Float64Array
  signals: Map<string, Float64Array>
  /** 事件 id -> 首次实际生效时刻（秒）；用于 window.triggerOn.event。 */
  eventTimes: Map<string, number>
}

function roundScore(value: number): number {
  return Math.round(value * 100) / 100
}

export function resolveRuntimeSignal(blocks: RuntimeBlock[], spec: string): RuntimeSignal {
  const dot = spec.lastIndexOf('.')
  if (dot <= 0 || dot === spec.length - 1) {
    throw new TestbenchError(`信号格式应为 blockId.port：${spec}`)
  }
  const blockId = spec.slice(0, dot)
  const port = spec.slice(dot + 1)
  const block = blocks.find((candidate) => candidate.id === blockId)
  if (!block) {
    throw new TestbenchError(`找不到运行时块 ${blockId}（信号 ${spec}）`)
  }
  const portIndex = block.outputPortIds.indexOf(port)
  if (portIndex < 0) {
    throw new TestbenchError(
      `运行时块 ${blockId} 没有输出端口 ${port}（可用：${block.outputPortIds.join(', ') || '无'}）`,
    )
  }
  return { key: `${block.id}.${port}`, block, portIndex }
}

function applyScenario(project: Project, scenario: TestbenchScenario): void {
  for (const [blockId, patch] of Object.entries(scenario.params ?? {})) {
    const block = project.blocks.find((candidate) => candidate.id === blockId)
    if (!block) {
      throw new TestbenchError(`工况「${scenario.id}」的 params 找不到顶层块 ${blockId}`)
    }
    block.params = { ...block.params, ...patch }
  }
  for (const [blockId, patch] of Object.entries(scenario.inputValues ?? {})) {
    const block = project.blocks.find((candidate) => candidate.id === blockId)
    if (!block) {
      throw new TestbenchError(`工况「${scenario.id}」的 inputValues 找不到顶层块 ${blockId}`)
    }
    block.inputValues = { ...(block.inputValues ?? {}), ...patch }
  }
  for (const [instanceId, patch] of Object.entries(scenario.functionInstances ?? {})) {
    const instances = (project.functionInstances ??= [])
    const instance = instances.find((candidate) => candidate.id === instanceId)
    if (!instance) {
      throw new TestbenchError(
        `工况「${scenario.id}」的 functionInstances 找不到函数实例 ${instanceId}`,
      )
    }
    instance.initArgs = { ...instance.initArgs, ...patch }
  }
  for (const [path, value] of Object.entries(scenario.overrides ?? {})) {
    try {
      applyOverrideValue(project, path, value)
    } catch (error) {
      if (error instanceof OverrideError) {
        throw new TestbenchError(`工况「${scenario.id}」overrides 错误：${error.message}`)
      }
      throw error
    }
  }
}

function resolveScenarioTicks(
  project: Project,
  testbench: TestbenchConfig,
  scenario: TestbenchScenario | undefined,
  options: EvaluateProjectOptions,
): number {
  const tickRate = project.global.tickRate
  if (options.ticks !== undefined) {
    return Math.max(1, Math.round(options.ticks))
  }
  if (options.seconds !== undefined) {
    return Math.max(1, Math.round(options.seconds * tickRate))
  }
  if (scenario?.ticks !== undefined) {
    return Math.max(1, scenario.ticks)
  }
  if (scenario?.seconds !== undefined) {
    return Math.max(1, Math.round(scenario.seconds * tickRate))
  }
  if (testbench.ticks !== undefined) {
    return Math.max(1, testbench.ticks)
  }
  if (testbench.seconds !== undefined) {
    return Math.max(1, Math.round(testbench.seconds * tickRate))
  }
  return Math.max(1, tickRate)
}

function collectSeries(
  simulation: Simulation,
  targetTicks: number,
  signals: RuntimeSignal[],
  scheduler: EventScheduler | null = null,
): ScenarioSeries {
  const times = new Float64Array(targetTicks)
  const arrays = new Map<string, Float64Array>()
  for (const signal of signals) {
    arrays.set(signal.key, new Float64Array(targetTicks))
  }
  for (let tick = 1; tick <= targetTicks; tick += 1) {
    const executingTick = simulation.tick
    scheduler?.beforeTick(executingTick)
    simulation.advance(1)
    const index = tick - 1
    times[index] = simulation.tick / simulation.tickRate
    for (const signal of signals) {
      const target = arrays.get(signal.key)
      if (target) {
        target[index] = signal.block.outputValues[signal.portIndex] ?? 0
      }
    }
    scheduler?.afterTick(executingTick)
  }
  return { times, signals: arrays, eventTimes: new Map() }
}

function selectWindow(
  series: ScenarioSeries,
  fromSeconds: number,
  toSeconds: number,
): { times: Float64Array; indices: number[] } | null {
  const epsilon = 1e-12
  const indices: number[] = []
  for (let index = 0; index < series.times.length; index += 1) {
    const time = series.times[index]
    if (time >= fromSeconds - epsilon && time <= toSeconds + epsilon) {
      indices.push(index)
    }
  }
  if (indices.length === 0) {
    return null
  }
  const times = new Float64Array(indices.length)
  for (let position = 0; position < indices.length; position += 1) {
    times[position] = series.times[indices[position]]
  }
  return { times, indices }
}

function pickValues(series: ScenarioSeries, key: string, indices: number[]): Float64Array {
  const source = series.signals.get(key)
  const result = new Float64Array(indices.length)
  if (!source) {
    return result
  }
  for (let position = 0; position < indices.length; position += 1) {
    result[position] = source[indices[position]]
  }
  return result
}

function referenceValues(
  series: ScenarioSeries,
  reference: string | number,
  indices: number[],
): Float64Array {
  if (typeof reference === 'number') {
    return new Float64Array(indices.length).fill(reference)
  }
  return pickValues(series, reference, indices)
}

function firstFinite(values: ArrayLike<number>): number | null {
  for (let index = 0; index < values.length; index += 1) {
    if (Number.isFinite(values[index])) {
      return values[index]
    }
  }
  return null
}

function lastFinite(values: ArrayLike<number>): number | null {
  for (let index = values.length - 1; index >= 0; index -= 1) {
    if (Number.isFinite(values[index])) {
      return values[index]
    }
  }
  return null
}

function finiteStats(values: ArrayLike<number>): {
  count: number
  min: number
  max: number
  mean: number
  rms: number
} | null {
  let count = 0
  let min = Number.POSITIVE_INFINITY
  let max = Number.NEGATIVE_INFINITY
  let sum = 0
  let sumSquares = 0
  for (let index = 0; index < values.length; index += 1) {
    const value = values[index]
    if (!Number.isFinite(value)) {
      continue
    }
    count += 1
    if (value < min) min = value
    if (value > max) max = value
    sum += value
    sumSquares += value * value
  }
  if (count === 0) {
    return null
  }
  return {
    count,
    min,
    max,
    mean: sum / count,
    rms: Math.sqrt(Math.max(0, sumSquares / count)),
  }
}

function findCrossing(
  times: ArrayLike<number>,
  values: ArrayLike<number>,
  startIndex: number,
  level: number,
  rising: boolean,
): { time: number; index: number } | null {
  if (startIndex <= 1 && values.length > 0) {
    const firstValue = values[0]
    if (Number.isFinite(firstValue) && (rising ? firstValue >= level : firstValue <= level)) {
      return { time: times[0], index: 0 }
    }
  }
  for (let index = Math.max(1, startIndex); index < values.length; index += 1) {
    const previous = values[index - 1]
    const current = values[index]
    if (!Number.isFinite(previous) || !Number.isFinite(current)) {
      continue
    }
    const crossed = rising
      ? previous < level && current >= level
      : previous > level && current <= level
    if (!crossed) {
      continue
    }
    const denominator = current - previous
    const ratio = denominator !== 0 ? (level - previous) / denominator : 0
    const clamped = Math.min(1, Math.max(0, ratio))
    const crossingTime = times[index - 1] + clamped * (times[index] - times[index - 1])
    return { time: crossingTime, index }
  }
  return null
}

interface TargetPair {
  initial: number
  target: number
  delta: number
}

function resolveTargetPair(
  metric: TestbenchMetric,
  signal: Float64Array,
  reference: Float64Array,
): TargetPair | null {
  const initial = metric.initial ?? firstFinite(signal)
  const target = lastFinite(reference)
  if (initial === null || target === null) {
    return null
  }
  return { initial, target, delta: target - initial }
}

interface ComputedMetric {
  value: number | null
  note?: string
  warning?: string
  details?: Record<string, unknown>
}

const ALIGN_TO_CYCLES_TYPES = new Set<TestbenchMetricType>([
  'thd',
  'harmonicContent',
  'harmonicFrequency',
  'phaseDifferenceDeg',
])

interface WindowResolution {
  window: { times: Float64Array; indices: number[] } | null
  note?: string
  warning?: string
}

function formatSeconds(value: number): string {
  return `${Number(value.toFixed(6))}`
}

function findTriggerTime(
  times: ArrayLike<number>,
  values: ArrayLike<number>,
  edge: 'rising' | 'falling',
  level: number | undefined,
): number | null {
  const length = Math.min(times.length, values.length)
  if (length < 2) {
    return null
  }
  if (level !== undefined) {
    for (let index = 1; index < length; index += 1) {
      const previous = values[index - 1]
      const current = values[index]
      if (!Number.isFinite(previous) || !Number.isFinite(current)) {
        continue
      }
      const crossed =
        edge === 'rising'
          ? previous < level && current >= level
          : previous > level && current <= level
      if (!crossed) {
        continue
      }
      const denominator = current - previous
      const ratio = denominator !== 0 ? (level - previous) / denominator : 0
      const clamped = Math.min(1, Math.max(0, ratio))
      return times[index - 1] + clamped * (times[index] - times[index - 1])
    }
    return null
  }

  let min = Number.POSITIVE_INFINITY
  let max = Number.NEGATIVE_INFINITY
  let count = 0
  for (let index = 0; index < length; index += 1) {
    const value = values[index]
    if (!Number.isFinite(value)) {
      continue
    }
    count += 1
    if (value < min) min = value
    if (value > max) max = value
  }
  const range = max - min
  if (count < 2 || range <= Number.EPSILON * 64 * Math.max(Math.abs(min), Math.abs(max), 1)) {
    return null
  }
  const threshold = (min + max) / 2
  const hysteresis = range * 0.05
  let armed = false
  let previousTime = Number.NaN
  let previousValue = Number.NaN
  for (let index = 0; index < length; index += 1) {
    const value = values[index]
    if (!Number.isFinite(value)) {
      armed = false
      previousTime = Number.NaN
      previousValue = Number.NaN
      continue
    }
    const time = times[index]
    if (edge === 'rising') {
      if (!armed && value <= threshold - hysteresis) {
        armed = true
      }
      if (
        armed &&
        Number.isFinite(previousValue) &&
        previousValue < threshold &&
        value >= threshold
      ) {
        const denominator = value - previousValue
        const ratio = denominator > 0 ? (threshold - previousValue) / denominator : 0
        return previousTime + ratio * (time - previousTime)
      }
    } else {
      if (!armed && value >= threshold + hysteresis) {
        armed = true
      }
      if (
        armed &&
        Number.isFinite(previousValue) &&
        previousValue > threshold &&
        value <= threshold
      ) {
        const denominator = value - previousValue
        const ratio = denominator < 0 ? (threshold - previousValue) / denominator : 0
        return previousTime + ratio * (time - previousTime)
      }
    }
    previousTime = time
    previousValue = value
  }
  return null
}

function resolveMetricWindow(
  metric: TestbenchMetric,
  series: ScenarioSeries,
  totalTime: number,
  resolveSignal: (spec: string) => string,
): WindowResolution {
  const config = metric.window
  const missing = (note: string, warning?: string): WindowResolution => ({
    window: null,
    note,
    ...(warning ? { warning } : {}),
  })
  if (!config) {
    const selected = selectWindow(series, 0, totalTime)
    return selected ? { window: selected } : missing('测量窗口内没有采样点')
  }
  if (config.lastSeconds !== undefined) {
    const from = Math.max(0, totalTime - config.lastSeconds)
    const selected = selectWindow(series, from, totalTime)
    return selected ? { window: selected } : missing('测量窗口内没有采样点')
  }
  if (config.lastCycles !== undefined) {
    const fundamentalHz = config.fundamentalHz ?? metric.fundamentalHz
    if (fundamentalHz === undefined) {
      return missing('window.lastCycles 需要 fundamentalHz')
    }
    const from = Math.max(0, totalTime - config.lastCycles / fundamentalHz)
    const selected = selectWindow(series, from, totalTime)
    return selected ? { window: selected } : missing('测量窗口内没有采样点')
  }
  if (config.triggerOn) {
    let triggerTime: number | null
    if (config.triggerOn.event !== undefined) {
      const eventId = config.triggerOn.event
      const firedAt = series.eventTimes.get(eventId)
      if (firedAt === undefined) {
        return missing(`触发事件 ${eventId} 未触发`)
      }
      triggerTime = firedAt
    } else {
      const triggerSignal = config.triggerOn.signal
      if (triggerSignal === undefined) {
        return missing('触发窗口缺少触发信号')
      }
      const triggerSpec = resolveSignal(triggerSignal)
      const triggerValues = series.signals.get(triggerSpec)
      if (!triggerValues) {
        return missing(`找不到触发信号 ${triggerSignal}`)
      }
      triggerTime = findTriggerTime(
        series.times,
        triggerValues,
        config.triggerOn.edge ?? 'rising',
        config.triggerOn.level,
      )
      if (triggerTime === null) {
        return missing('触发窗口未在信号上找到指定边沿穿越')
      }
    }
    const start = triggerTime + (config.offsetSeconds ?? 0)
    if (start >= totalTime) {
      const message = `触发窗口起点 ${formatSeconds(start)}s 超出运行时长 ${formatSeconds(totalTime)}s`
      return missing(message, message)
    }
    const requestedEnd =
      config.durationSeconds !== undefined ? start + config.durationSeconds : totalTime
    if (requestedEnd <= start) {
      return missing('触发窗口为空')
    }
    let warning: string | undefined
    let end = requestedEnd
    if (config.durationSeconds !== undefined && requestedEnd > totalTime) {
      warning = `触发窗口结束时间 ${formatSeconds(requestedEnd)}s 超出运行时长 ${formatSeconds(totalTime)}s，按运行结束截断`
      end = totalTime
    }
    const selected = selectWindow(series, start, end)
    return selected
      ? { window: selected, ...(warning ? { warning } : {}) }
      : missing('测量窗口内没有采样点')
  }
  const from = config.fromSeconds ?? 0
  const to = config.toSeconds ?? totalTime
  if (from >= totalTime) {
    const message = `窗口起点 ${formatSeconds(from)}s 超出运行时长 ${formatSeconds(totalTime)}s`
    return missing(message, message)
  }
  if (to <= from) {
    return missing('测量窗口为空')
  }
  let warning: string | undefined
  let effectiveTo = to
  if (config.toSeconds !== undefined && config.toSeconds > totalTime) {
    warning = `window.toSeconds=${formatSeconds(config.toSeconds)}s 超出运行时长 ${formatSeconds(totalTime)}s，按运行结束截断`
    effectiveTo = totalTime
  }
  const selected = selectWindow(series, from, effectiveTo)
  return selected
    ? { window: selected, ...(warning ? { warning } : {}) }
    : missing('测量窗口内没有采样点')
}

function alignWindowToCycles(
  times: Float64Array,
  indices: number[],
  frequencyHz: number,
): { times: Float64Array; indices: number[]; cycles: number } {
  const length = times.length
  if (length < 3 || !Number.isFinite(frequencyHz) || frequencyHz <= 0) {
    return { times, indices, cycles: 0 }
  }
  const duration = times[length - 1] - times[0]
  const cyclesRaw = duration * frequencyHz
  if (cyclesRaw < 0.5) {
    return { times, indices, cycles: 0 }
  }
  let cycles = Math.floor(cyclesRaw + 1e-9)
  const fraction = cyclesRaw - cycles
  const sampleStepCycles = Math.abs(times[1] - times[0]) * frequencyHz
  if (fraction >= 1 - sampleStepCycles * 1.01 - 1e-9) {
    cycles += 1
  }
  if (cycles < 1) {
    return { times, indices, cycles: 0 }
  }
  const alignedDuration = cycles / frequencyHz
  const targetStart = times[length - 1] - alignedDuration
  if (targetStart <= times[0] + 1e-12) {
    return { times, indices, cycles }
  }
  const newTimes: number[] = []
  const newIndices: number[] = []
  for (let index = 0; index < length; index += 1) {
    if (times[index] >= targetStart - 1e-12) {
      newTimes.push(times[index])
      newIndices.push(indices[index])
    }
  }
  if (newIndices.length < 2) {
    return { times, indices, cycles: 0 }
  }
  return { times: Float64Array.from(newTimes), indices: newIndices, cycles }
}

interface PowerStats {
  count: number
  meanPower: number
  voltageRms: number
  currentRms: number
}

function computePowerStats(
  voltage: ArrayLike<number>,
  current: ArrayLike<number>,
): PowerStats | null {
  const length = Math.min(voltage.length, current.length)
  let count = 0
  let sumPower = 0
  let sumVoltageSquares = 0
  let sumCurrentSquares = 0
  for (let index = 0; index < length; index += 1) {
    const v = voltage[index]
    const i = current[index]
    if (!Number.isFinite(v) || !Number.isFinite(i)) {
      continue
    }
    count += 1
    sumPower += v * i
    sumVoltageSquares += v * v
    sumCurrentSquares += i * i
  }
  if (count === 0) {
    return null
  }
  return {
    count,
    meanPower: sumPower / count,
    voltageRms: Math.sqrt(Math.max(0, sumVoltageSquares / count)),
    currentRms: Math.sqrt(Math.max(0, sumCurrentSquares / count)),
  }
}

function normalizeDegrees(value: number): number {
  let degrees = ((((value + 180) % 360) + 360) % 360) - 180
  if (degrees === -180) {
    degrees = 180
  }
  return degrees
}

function fundamentalAmplitudeValid(
  analysis: ReturnType<typeof analyzeHarmonics>,
  signal: ArrayLike<number>,
): analysis is NonNullable<ReturnType<typeof analyzeHarmonics>> {
  if (!analysis || !Number.isFinite(analysis.fundamentalAmplitude)) {
    return false
  }
  const stats = finiteStats(signal)
  if (!stats) {
    return false
  }
  const maxAbs = Math.max(Math.abs(stats.min), Math.abs(stats.max))
  return maxAbs > 0 && analysis.fundamentalAmplitude > maxAbs * 1e-9
}

function harmonicDetails(
  analysis: NonNullable<ReturnType<typeof analyzeHarmonics>>,
  limit = 5,
): Array<Record<string, unknown>> {
  return analysis.components
    .filter((component) => component.order >= 2 && component.relativePercent !== null)
    .slice()
    .sort((left, right) => (right.relativePercent ?? 0) - (left.relativePercent ?? 0))
    .slice(0, limit)
    .map((component) => ({
      order: component.order,
      frequencyHz: component.frequencyHz,
      amplitude: component.amplitude,
      relativePercent: component.relativePercent,
    }))
}

function metricIdOf(metric: TestbenchMetric, index: number): string {
  return (
    metric.id ??
    `${metric.type}:${metric.signal ?? metric.signalA ?? metric.signalB ?? 'expr'}#${index + 1}`
  )
}

function metricSignalLabel(metric: TestbenchMetric): string {
  return metric.signal ?? metric.signalA ?? metric.signalB ?? 'expression'
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function expressionMentioned(expression: string, name: string): boolean {
  return new RegExp(`(?<![A-Za-z0-9_])${escapeRegExp(name)}(?![A-Za-z0-9_])`).test(expression)
}

function expressionVariableEntries(
  metric: TestbenchMetric,
  projectAliases: Record<string, string> | undefined,
): Array<{ name: string; spec: string }> {
  const entries = new Map<string, string>()
  const expression = metric.expr ?? ''
  for (const [alias, target] of Object.entries(projectAliases ?? {})) {
    if (expressionMentioned(expression, alias)) {
      entries.set(alias, target)
    }
  }
  for (const [name, spec] of Object.entries(metric.vars ?? {})) {
    entries.set(name, spec)
  }
  return [...entries.entries()].map(([name, spec]) => ({ name, spec }))
}

function collectMetricSignalSpecs(
  metric: TestbenchMetric,
  projectAliases: Record<string, string> | undefined,
): string[] {
  const specs: string[] = []
  const push = (spec: string | undefined): void => {
    if (spec) {
      specs.push(spec)
    }
  }
  push(metric.signal)
  if (typeof metric.reference === 'string') {
    push(metric.reference)
  }
  push(metric.voltage)
  push(metric.current)
  push(metric.input?.voltage)
  push(metric.input?.current)
  push(metric.output?.voltage)
  push(metric.output?.current)
  push(metric.tripSignal)
  push(metric.trigger?.signal)
  push(metric.window?.triggerOn?.signal)
  if (metric.type === 'expression') {
    for (const entry of expressionVariableEntries(metric, projectAliases)) {
      push(entry.spec)
    }
  }
  return specs
}

function aggregateValues(
  values: ArrayLike<number>,
  aggregate: NonNullable<TestbenchMetric['aggregate']>,
): number | null {
  const stats = finiteStats(values)
  if (!stats) {
    return null
  }
  switch (aggregate) {
    case 'first':
      return firstFinite(values)
    case 'final':
      return lastFinite(values)
    case 'min':
      return stats.min
    case 'max':
      return stats.max
    case 'mean':
      return stats.mean
    case 'rms':
      return stats.rms
    case 'peakToPeak':
      return stats.max - stats.min
    case 'absoluteMax':
      return Math.max(Math.abs(stats.min), Math.abs(stats.max))
    default:
      return null
  }
}

interface CrossSideValue {
  value: number | null
  note?: string
}

function computeMetricValue(
  metric: TestbenchMetric,
  series: ScenarioSeries,
  totalTime: number,
  resolveSignal: (spec: string) => string,
  projectAliases?: Record<string, string>,
): ComputedMetric {
  if (crossScenarioMetricTypes.has(metric.type)) {
    return { value: null, note: '跨工况指标不在单工况中计算' }
  }
  const resolution = resolveMetricWindow(metric, series, totalTime, resolveSignal)
  if (!resolution.window) {
    return {
      value: null,
      note: resolution.note ?? '测量窗口为空',
      ...(resolution.warning ? { warning: resolution.warning } : {}),
    }
  }
  const windowWarning = resolution.warning
  let { times, indices } = resolution.window
  let alignmentNote: string | undefined
  const signalResolved = metric.signal ? resolveSignal(metric.signal) : ''

  let fundamentalHz = metric.fundamentalHz ?? metric.window?.fundamentalHz
  if (metric.type === 'phaseDifferenceDeg' && fundamentalHz === undefined) {
    const initialSignal = pickValues(series, signalResolved, indices)
    const detected = measureChannel(times, initialSignal).frequencyHz
    if (detected !== null) {
      fundamentalHz = detected
    }
  }
  const alignEnabled = ALIGN_TO_CYCLES_TYPES.has(metric.type) && metric.alignToCycles !== false
  let alignedCycles: number | null = null
  if (alignEnabled) {
    if (fundamentalHz !== undefined) {
      const aligned = alignWindowToCycles(times, indices, fundamentalHz)
      times = aligned.times
      indices = aligned.indices
      alignedCycles = aligned.cycles
      if (aligned.cycles === 0) {
        alignmentNote = '有效窗口不足 1 个基波周期，未做整周期对齐'
      }
    } else if (metric.type === 'phaseDifferenceDeg') {
      return { value: null, note: '无法检测基波频率，请指定 fundamentalHz' }
    }
  }

  const effectiveWindow = {
    fromSeconds: times[0] ?? 0,
    toSeconds: times[times.length - 1] ?? 0,
    sampleCount: times.length,
    ...(alignedCycles !== null ? { cycles: alignedCycles } : {}),
  }
  const finish = (
    value: number | null,
    details: Record<string, unknown> = {},
    caseNote?: string,
  ): ComputedMetric => {
    const notes = [caseNote ?? alignmentNote, windowWarning].filter((note): note is string =>
      Boolean(note),
    )
    return {
      value,
      ...(notes.length > 0 ? { note: notes.join('；') } : {}),
      ...(windowWarning ? { warning: windowWarning } : {}),
      details: { effectiveWindow, ...details },
    }
  }

  const signal = metric.signal ? pickValues(series, signalResolved, indices) : new Float64Array(0)
  const reference =
    metric.reference !== undefined
      ? referenceValues(
          series,
          typeof metric.reference === 'string' ? resolveSignal(metric.reference) : metric.reference,
          indices,
        )
      : null

  switch (metric.type) {
    case 'first':
      return finish(firstFinite(signal))
    case 'final':
      return finish(lastFinite(signal))
    case 'min':
    case 'max':
    case 'mean':
    case 'rms':
    case 'peakToPeak':
    case 'absoluteMax':
    case 'acRms': {
      const stats = finiteStats(signal)
      if (!stats) {
        return finish(null, {}, '窗口内没有有效数值')
      }
      switch (metric.type) {
        case 'min':
          return finish(stats.min)
        case 'max':
          return finish(stats.max)
        case 'mean':
          return finish(stats.mean)
        case 'rms':
          return finish(stats.rms)
        case 'peakToPeak':
          return finish(stats.max - stats.min)
        case 'absoluteMax':
          return finish(Math.max(Math.abs(stats.min), Math.abs(stats.max)))
        case 'acRms': {
          const value = Math.sqrt(Math.max(0, stats.rms * stats.rms - stats.mean * stats.mean))
          return finish(value, { rms: stats.rms, mean: stats.mean })
        }
        default:
          return finish(null)
      }
    }
    case 'frequencyHz':
    case 'period': {
      const measured = measureChannel(times, signal)
      const value = metric.type === 'frequencyHz' ? measured.frequencyHz : measured.periodSeconds
      return finish(
        value,
        {
          method: 'midpoint-hysteresis',
          frequencyHz: measured.frequencyHz,
          periodSeconds: measured.periodSeconds,
          min: measured.min,
          max: measured.max,
        },
        value === null ? '无法估计频率（信号近似直流、幅值过低或不足两个周期）' : undefined,
      )
    }
    case 'rmsRatio': {
      if (!reference) {
        return finish(null, {}, '缺少参考信号')
      }
      const signalStats = finiteStats(signal)
      const referenceStats = finiteStats(reference)
      if (!signalStats || !referenceStats) {
        return finish(null, {}, '窗口内没有有效数值')
      }
      if (referenceStats.rms <= 0) {
        return finish(null, {}, '参考信号 RMS 为 0，无法计算比例')
      }
      return finish(signalStats.rms / referenceStats.rms, {
        signalRms: signalStats.rms,
        referenceRms: referenceStats.rms,
      })
    }
    case 'power':
    case 'powerFactor': {
      if (!metric.voltage || !metric.current) {
        return finish(null, {}, '缺少 voltage 或 current 信号')
      }
      const voltage = pickValues(series, resolveSignal(metric.voltage), indices)
      const current = pickValues(series, resolveSignal(metric.current), indices)
      const stats = computePowerStats(voltage, current)
      if (!stats) {
        return finish(null, {}, '窗口内没有有效采样点')
      }
      if (metric.type === 'power') {
        return finish(stats.meanPower, {
          voltageRms: stats.voltageRms,
          currentRms: stats.currentRms,
          sampleCount: stats.count,
        })
      }
      const apparentPower = stats.voltageRms * stats.currentRms
      if (apparentPower <= 0 || !Number.isFinite(apparentPower)) {
        return finish(null, {}, '电压或电流有效值为 0，无法计算功率因数')
      }
      return finish(stats.meanPower / apparentPower, {
        activePower: stats.meanPower,
        apparentPower,
        voltageRms: stats.voltageRms,
        currentRms: stats.currentRms,
      })
    }
    case 'efficiency': {
      if (!metric.input || !metric.output) {
        return finish(null, {}, '缺少 input 或 output 电压 / 电流信号')
      }
      const inputVoltage = pickValues(series, resolveSignal(metric.input.voltage), indices)
      const inputCurrent = pickValues(series, resolveSignal(metric.input.current), indices)
      const outputVoltage = pickValues(series, resolveSignal(metric.output.voltage), indices)
      const outputCurrent = pickValues(series, resolveSignal(metric.output.current), indices)
      const inputStats = computePowerStats(inputVoltage, inputCurrent)
      const outputStats = computePowerStats(outputVoltage, outputCurrent)
      if (!inputStats || !outputStats) {
        return finish(null, {}, '窗口内没有有效采样点')
      }
      if (Math.abs(inputStats.meanPower) < 1e-15) {
        return finish(null, {}, '输入功率为 0，无法计算效率')
      }
      return finish(outputStats.meanPower / inputStats.meanPower, {
        inputPower: inputStats.meanPower,
        outputPower: outputStats.meanPower,
        inputVoltageRms: inputStats.voltageRms,
        inputCurrentRms: inputStats.currentRms,
        outputVoltageRms: outputStats.voltageRms,
        outputCurrentRms: outputStats.currentRms,
      })
    }
    case 'thd': {
      if (fundamentalHz === undefined) {
        return finish(null, {}, '缺少 fundamentalHz')
      }
      const maxOrder = metric.maxOrder ?? 20
      const analysis = analyzeHarmonics(times, signal, fundamentalHz, maxOrder)
      if (!analysis || analysis.thdPercent === null) {
        return finish(null, {}, '无法计算 THD（基波无效或采样不足）')
      }
      return finish(analysis.thdPercent, {
        fundamentalHz,
        fundamentalAmplitude: analysis.fundamentalAmplitude,
        fundamentalRms: analysis.fundamentalRms,
        maxOrder,
        harmonics: harmonicDetails(analysis),
      })
    }
    case 'harmonicContent': {
      if (fundamentalHz === undefined || metric.order === undefined) {
        return finish(null, {}, '缺少 fundamentalHz 或 order')
      }
      const maxOrder = Math.max(metric.maxOrder ?? 20, metric.order)
      const analysis = analyzeHarmonics(times, signal, fundamentalHz, maxOrder)
      if (!analysis) {
        return finish(null, {}, '采样不足或基波频率超出 Nyquist 限制')
      }
      const component = analysis.components.find((entry) => entry.order === metric.order)
      if (!component) {
        return finish(null, {}, `谐波次数 ${metric.order} 超出分析上限或 Nyquist 限制`)
      }
      if (component.relativePercent === null) {
        return finish(null, {}, '基波无效，无法计算谐波含有率')
      }
      return finish(component.relativePercent, {
        order: component.order,
        frequencyHz: component.frequencyHz,
        amplitude: component.amplitude,
        relativePercent: component.relativePercent,
        fundamentalHz,
        fundamentalAmplitude: analysis.fundamentalAmplitude,
      })
    }
    case 'harmonicFrequency': {
      if (fundamentalHz === undefined) {
        return finish(null, {}, '缺少 fundamentalHz')
      }
      const maxOrder = metric.maxOrder ?? 20
      const minOrder = metric.minOrder ?? 2
      if (minOrder > maxOrder) {
        return finish(null, {}, 'minOrder 不能大于 maxOrder')
      }
      const analysis = analyzeHarmonics(times, signal, fundamentalHz, maxOrder)
      if (!fundamentalAmplitudeValid(analysis, signal)) {
        return finish(null, {}, '基波无效，无法分析谐波')
      }
      const candidates = analysis.components
        .filter((component) => component.order >= minOrder && component.relativePercent !== null)
        .slice()
        .sort((left, right) => right.amplitude - left.amplitude)
      if (candidates.length === 0) {
        return finish(null, {}, '指定范围内没有可分析的谐波分量')
      }
      const dominant = candidates[0]
      return finish(dominant.frequencyHz, {
        order: dominant.order,
        frequencyHz: dominant.frequencyHz,
        amplitude: dominant.amplitude,
        relativePercent: dominant.relativePercent,
        fundamentalHz,
        minOrder,
        maxOrder,
      })
    }
    case 'phaseDifferenceDeg': {
      if (!reference) {
        return finish(null, {}, '缺少参考信号')
      }
      if (fundamentalHz === undefined) {
        return finish(null, {}, '缺少 fundamentalHz')
      }
      const signalAnalysis = analyzeHarmonics(times, signal, fundamentalHz, 1)
      const referenceAnalysis = analyzeHarmonics(times, reference, fundamentalHz, 1)
      if (
        !fundamentalAmplitudeValid(signalAnalysis, signal) ||
        !fundamentalAmplitudeValid(referenceAnalysis, reference)
      ) {
        return finish(null, {}, '信号或参考信号的基波幅值无效，无法计算相位差')
      }
      const signalPhase = signalAnalysis.components[0].phaseDeg
      const referencePhase = referenceAnalysis.components[0].phaseDeg
      const difference = normalizeDegrees(signalPhase - referencePhase)
      return finish(difference, {
        fundamentalHz,
        signalPhaseDeg: signalPhase,
        referencePhaseDeg: referencePhase,
        differenceDeg: difference,
      })
    }
    case 'expression': {
      if (!metric.expr) {
        return finish(null, {}, '缺少 expr')
      }
      const variables = new Map<string, Float64Array>()
      const entries = expressionVariableEntries(metric, projectAliases)
      for (const entry of entries) {
        const resolved = resolveSignal(entry.spec)
        const source = series.signals.get(resolved)
        if (!source) {
          throw new ExpressionError(`变量 ${entry.name} 对应的信号 ${entry.spec} 不存在或未被采样`)
        }
        variables.set(entry.name, pickValues(series, resolved, indices))
      }
      const value = evaluateSeriesExpression(metric.expr, variables)
      if (!Number.isFinite(value)) {
        return finish(
          null,
          {
            expression: metric.expr,
            variables: Object.fromEntries(
              entries.map((entry) => [entry.name, resolveSignal(entry.spec)]),
            ),
          },
          '表达式结果非有限（NaN / Infinity 或除零）',
        )
      }
      return finish(value, {
        expression: metric.expr,
        variables: Object.fromEntries(
          entries.map((entry) => [entry.name, resolveSignal(entry.spec)]),
        ),
      })
    }
    case 'tripTime': {
      const edge = metric.edge ?? 'rising'
      const level = metric.level ?? 0.5
      const crossing = findCrossing(times, signal, 1, level, edge === 'rising')
      if (!crossing) {
        return finish(null, { edge, level }, '触发 / 保护信号在窗口内未达到触发条件')
      }
      return finish(crossing.time, {
        edge,
        level,
        crossingIndex: crossing.index,
      })
    }
    case 'tripPeak': {
      if (!metric.tripSignal) {
        return finish(null, {}, '缺少 tripSignal')
      }
      const edge = metric.edge ?? 'rising'
      const level = metric.level ?? 0.5
      const tripValues = pickValues(series, resolveSignal(metric.tripSignal), indices)
      const crossing = findCrossing(times, tripValues, 1, level, edge === 'rising')
      if (!crossing) {
        return finish(null, { edge, level }, '触发 / 保护信号在窗口内未触发')
      }
      let maxAbsolute = 0
      let maxSigned = Number.NEGATIVE_INFINITY
      let count = 0
      const endIndex = Math.min(signal.length - 1, crossing.index)
      for (let index = 0; index <= endIndex; index += 1) {
        const value = signal[index]
        if (!Number.isFinite(value)) {
          continue
        }
        count += 1
        const magnitude = Math.abs(value)
        if (magnitude > maxAbsolute) {
          maxAbsolute = magnitude
        }
        if (value > maxSigned) {
          maxSigned = value
        }
      }
      if (count === 0) {
        return finish(
          null,
          { edge, level, tripTime: crossing.time },
          '触发前没有被测量信号的有效采样',
        )
      }
      const value = metric.absolute === false ? maxSigned : maxAbsolute
      return finish(value, {
        edge,
        level,
        tripTime: crossing.time,
        sampleCount: count,
      })
    }
    case 'recoveryTime': {
      if (!reference) {
        return finish(null, {}, '缺少 reference')
      }
      const pair = resolveTargetPair(metric, signal, reference)
      if (!pair) {
        return finish(null, {}, '窗口内没有有效数值')
      }
      const band = metric.tolerance ?? (Math.abs(pair.delta) * (metric.tolerancePercent ?? 2)) / 100
      let triggerTime = times[0] ?? 0
      let startIndex = 0
      if (metric.trigger) {
        const edge = metric.trigger.edge ?? 'rising'
        const level = metric.trigger.level ?? 0.5
        const triggerValues = pickValues(series, resolveSignal(metric.trigger.signal), indices)
        const crossing = findCrossing(times, triggerValues, 1, level, edge === 'rising')
        if (!crossing) {
          return finish(
            null,
            { band, triggerEdge: edge, triggerLevel: level },
            '触发信号在窗口内未触发',
          )
        }
        triggerTime = crossing.time
        startIndex = 0
        while (startIndex < times.length && times[startIndex] < triggerTime - 1e-12) {
          startIndex += 1
        }
        if (startIndex >= times.length) {
          return finish(null, { band, triggerTime }, '触发时刻位于窗口末尾')
        }
      }
      let lastOutside = -1
      for (let index = startIndex; index < signal.length; index += 1) {
        const value = signal[index]
        if (!Number.isFinite(value) || Math.abs(value - pair.target) > band) {
          lastOutside = index
        }
      }
      if (lastOutside >= signal.length - 1) {
        return finish(
          null,
          { triggerTime, target: pair.target, band },
          '信号在观察窗口结束前未恢复到误差带',
        )
      }
      const recoveredIndex = lastOutside < startIndex ? startIndex : lastOutside + 1
      const value = Math.max(0, times[recoveredIndex] - triggerTime)
      return finish(value, {
        triggerTime,
        recoveredAt: times[recoveredIndex],
        target: pair.target,
        band,
      })
    }
    case 'rmsError':
    case 'maxAbsError':
    case 'meanError':
    case 'steadyStateError': {
      if (!reference) {
        return finish(null, {}, '缺少 reference')
      }
      let count = 0
      let sum = 0
      let sumSquares = 0
      let maxAbs = 0
      for (let index = 0; index < signal.length; index += 1) {
        const actual = signal[index]
        const expected = reference[index]
        if (!Number.isFinite(actual) || !Number.isFinite(expected)) {
          continue
        }
        const difference = actual - expected
        count += 1
        sum += difference
        sumSquares += difference * difference
        const magnitude = Math.abs(difference)
        if (magnitude > maxAbs) {
          maxAbs = magnitude
        }
      }
      if (count === 0) {
        return finish(null, {}, '窗口内没有有效数值')
      }
      switch (metric.type) {
        case 'rmsError':
          return finish(Math.sqrt(Math.max(0, sumSquares / count)))
        case 'maxAbsError':
          return finish(maxAbs)
        case 'meanError':
          return finish(sum / count)
        case 'steadyStateError':
          return finish(Math.abs(sum / count))
        default:
          return finish(null)
      }
    }
    case 'overshoot': {
      if (!reference) {
        return finish(null, {}, '缺少 reference')
      }
      const pair = resolveTargetPair(metric, signal, reference)
      const stats = finiteStats(signal)
      if (!pair || !stats) {
        return finish(null, {}, '窗口内没有有效数值')
      }
      if (Math.abs(pair.delta) <= 1e-12) {
        return finish(0, { initial: pair.initial, target: pair.target }, '阶跃幅度为 0')
      }
      const excess =
        pair.delta > 0 ? Math.max(0, stats.max - pair.target) : Math.max(0, pair.target - stats.min)
      return finish((excess / Math.abs(pair.delta)) * 100, {
        initial: pair.initial,
        target: pair.target,
        peak: pair.delta > 0 ? stats.max : stats.min,
      })
    }
    case 'riseTime': {
      if (!reference) {
        return finish(null, {}, '缺少 reference')
      }
      const pair = resolveTargetPair(metric, signal, reference)
      if (!pair) {
        return finish(null, {}, '窗口内没有有效数值')
      }
      if (Math.abs(pair.delta) <= 1e-12) {
        return finish(0, { initial: pair.initial, target: pair.target }, '阶跃幅度为 0')
      }
      const rising = pair.delta > 0
      const level10 = pair.initial + 0.1 * pair.delta
      const level90 = pair.initial + 0.9 * pair.delta
      const first = findCrossing(times, signal, 1, level10, rising)
      if (!first) {
        return finish(null, {}, '信号未到达 10% 阶跃位置')
      }
      const second = findCrossing(times, signal, first.index, level90, rising)
      if (!second) {
        return finish(null, {}, '信号未到达 90% 阶跃位置')
      }
      const value = Math.max(0, second.time - first.time)
      return finish(value, { initial: pair.initial, target: pair.target })
    }
    case 'settlingTime': {
      if (!reference) {
        return finish(null, {}, '缺少 reference')
      }
      const pair = resolveTargetPair(metric, signal, reference)
      if (!pair) {
        return finish(null, {}, '窗口内没有有效数值')
      }
      const band = metric.tolerance ?? (Math.abs(pair.delta) * (metric.tolerancePercent ?? 2)) / 100
      let lastOutside = -1
      for (let index = 0; index < signal.length; index += 1) {
        const value = signal[index]
        if (!Number.isFinite(value)) {
          lastOutside = index
          continue
        }
        if (Math.abs(value - pair.target) > band) {
          lastOutside = index
        }
      }
      if (lastOutside < 0) {
        return finish(0, { initial: pair.initial, target: pair.target, band })
      }
      if (lastOutside >= signal.length - 1) {
        return finish(
          null,
          { initial: pair.initial, target: pair.target, band },
          '信号在窗口结束前未进入误差带',
        )
      }
      return finish(times[lastOutside + 1], {
        initial: pair.initial,
        target: pair.target,
        band,
      })
    }
    default:
      return finish(null, {}, `未知指标类型 ${String(metric.type)}`)
  }
}

function defaultUnit(type: TestbenchMetricType): string | undefined {
  if (
    type === 'riseTime' ||
    type === 'settlingTime' ||
    type === 'period' ||
    type === 'tripTime' ||
    type === 'recoveryTime'
  ) {
    return 's'
  }
  if (type === 'overshoot' || type === 'thd' || type === 'harmonicContent') {
    return '%'
  }
  if (type === 'frequencyHz' || type === 'harmonicFrequency') {
    return 'Hz'
  }
  if (type === 'phaseDifferenceDeg') {
    return '°'
  }
  if (type === 'power') {
    return 'W'
  }
  return undefined
}

function evaluateMetric(
  metric: TestbenchMetric,
  index: number,
  series: ScenarioSeries,
  totalTime: number,
  resolveSignal: (spec: string) => string,
  projectAliases?: Record<string, string>,
): { result: MetricResult; violations: MetricViolation[]; warning?: string } {
  const id = metricIdOf(metric, index)
  const signalLabel = metricSignalLabel(metric)
  const weight = metric.weight ?? 1
  let computed: ComputedMetric
  try {
    computed = computeMetricValue(metric, series, totalTime, resolveSignal, projectAliases)
  } catch (error) {
    if (error instanceof ExpressionError) {
      throw new TestbenchError(`指标 ${id} 表达式错误：${error.message}`)
    }
    throw error
  }
  const value = computed.value
  const violations: MetricViolation[] = []
  const finite = value !== null && Number.isFinite(value)
  let passed = finite
  let excess: number | null = finite ? 0 : null

  if (!finite) {
    violations.push({
      metricId: id,
      type: metric.type,
      signal: signalLabel,
      value: value ?? null,
      limit: 'value',
      bound: null,
      excess: null,
      reason: computed.note ?? '无法计算指标',
    })
  } else {
    if (metric.max !== undefined && value > metric.max) {
      passed = false
      const overflow = value - metric.max
      excess = (excess ?? 0) + overflow
      violations.push({
        metricId: id,
        type: metric.type,
        signal: signalLabel,
        value,
        limit: 'max',
        bound: metric.max,
        excess: overflow,
      })
    }
    if (metric.min !== undefined && value < metric.min) {
      passed = false
      const overflow = metric.min - value
      excess = (excess ?? 0) + overflow
      violations.push({
        metricId: id,
        type: metric.type,
        signal: signalLabel,
        value,
        limit: 'min',
        bound: metric.min,
        excess: overflow,
      })
    }
  }

  const resolvedSignal = metric.signal ? resolveSignal(metric.signal) : undefined
  return {
    result: {
      id,
      type: metric.type,
      signal: signalLabel,
      ...(resolvedSignal && resolvedSignal !== metric.signal ? { resolvedSignal } : {}),
      ...(metric.reference !== undefined ? { reference: metric.reference } : {}),
      value,
      unit: metric.unit ?? defaultUnit(metric.type),
      weight,
      ...(metric.min !== undefined ? { min: metric.min } : {}),
      ...(metric.max !== undefined ? { max: metric.max } : {}),
      passed,
      score: passed ? 1 : 0,
      excess,
      ...(computed.note ? { note: computed.note } : {}),
      ...(computed.details ? { details: computed.details } : {}),
    },
    violations,
    ...(computed.warning ? { warning: computed.warning } : {}),
  }
}

interface ScenarioRunOutput {
  result: ScenarioEvaluationResult
  crossValues: Map<string, CrossSideValue>
  warnings: EvaluationWarning[]
}

interface CrossRequest {
  key: string
  metric: TestbenchMetric
  metricIndex: number
  spec: string
  side: 'A' | 'B'
}

function effectiveMetric(metric: TestbenchMetric, testbench: TestbenchConfig): TestbenchMetric {
  const defaultWindow = testbench.metricsDefaults?.window
  if (metric.window !== undefined || defaultWindow === undefined) {
    return metric
  }
  return { ...metric, window: defaultWindow }
}

function scenarioEffectiveMetrics(
  testbench: TestbenchConfig,
  scenario: TestbenchScenario,
): Array<{ metric: TestbenchMetric; index: number }> {
  const source = scenario.metrics ?? testbench.metrics
  return source
    .map((metric, index) => ({ metric: effectiveMetric(metric, testbench), index }))
    .filter(({ metric }) => !crossScenarioMetricTypes.has(metric.type))
}

function runScenario(
  baseProject: Project,
  testbench: TestbenchConfig,
  scenario: TestbenchScenario,
  options: EvaluateProjectOptions,
): ScenarioRunOutput {
  const project = structuredClone(baseProject)
  project.global = { ...project.global, mode: 'max' }
  applyScenario(project, scenario)
  const tickRate = project.global.tickRate
  const targetTicks = resolveScenarioTicks(project, testbench, scenario, options)
  const { simulation, issues, origins } = compileProject(project)
  const errors = issues.filter((issue) => issue.severity === 'error')
  if (!simulation || errors.length > 0) {
    const messages = errors.map((issue) => issue.message).join('；')
    throw new TestbenchError(`工况「${scenario.id}」无法编译${messages ? `：${messages}` : ''}`)
  }

  const eventBatches: EventBatch[] = []
  for (const batch of options.events ?? []) {
    if (batch.events.length > 0) {
      eventBatches.push(batch)
    }
  }
  if (testbench.events && testbench.events.length > 0) {
    eventBatches.push({ source: 'testbench', events: testbench.events })
  }
  if (scenario.events && scenario.events.length > 0) {
    eventBatches.push({ source: 'scenario', events: scenario.events })
  }
  let scheduler: EventScheduler | null = null
  if (eventBatches.length > 0) {
    try {
      scheduler = new EventScheduler({
        project,
        simulation,
        origins,
        batches: eventBatches,
      })
    } catch (error) {
      if (error instanceof EventConfigError) {
        throw new TestbenchError(`工况「${scenario.id}」事件配置错误：${error.message}`)
      }
      throw error
    }
  }

  const resolveSignal = (spec: string): string => resolveSignalSpec(project, spec)
  const signalSpecs = new Set<string>()
  const addSignalSpec = (spec: string | undefined): void => {
    if (spec) {
      signalSpecs.add(resolveSignal(spec))
    }
  }
  const singleMetrics = scenarioEffectiveMetrics(testbench, scenario)
  for (const { metric } of singleMetrics) {
    for (const spec of collectMetricSignalSpecs(metric, project.signals)) {
      addSignalSpec(spec)
    }
  }

  const crossRequests: CrossRequest[] = []
  testbench.metrics.forEach((rawMetric, index) => {
    if (!crossScenarioMetricTypes.has(rawMetric.type)) {
      return
    }
    const metric = effectiveMetric(rawMetric, testbench)
    const id = metricIdOf(metric, index)
    if (metric.scenarioA === scenario.id) {
      const spec = metric.signalA ?? metric.signal
      if (spec) {
        crossRequests.push({ key: `${id}:A`, metric, metricIndex: index, spec, side: 'A' })
      }
      addSignalSpec(metric.window?.triggerOn?.signal)
    }
    if (metric.scenarioB === scenario.id) {
      const spec = metric.signalB ?? metric.signal
      if (spec) {
        crossRequests.push({ key: `${id}:B`, metric, metricIndex: index, spec, side: 'B' })
      }
      addSignalSpec(metric.window?.triggerOn?.signal)
    }
  })
  for (const request of crossRequests) {
    addSignalSpec(request.spec)
  }

  const referencedEvents = new Set<string>()
  for (const { metric } of singleMetrics) {
    if (metric.window?.triggerOn?.event !== undefined) {
      referencedEvents.add(metric.window.triggerOn.event)
    }
  }
  for (const request of crossRequests) {
    if (request.metric.window?.triggerOn?.event !== undefined) {
      referencedEvents.add(request.metric.window.triggerOn.event)
    }
  }
  for (const eventId of referencedEvents) {
    if (!scheduler?.hasEvent(eventId)) {
      throw new TestbenchError(
        `工况「${scenario.id}」的指标 window.triggerOn 引用了不存在的事件 ${eventId}`,
      )
    }
  }

  let resolved: RuntimeSignal[]
  try {
    resolved = [...signalSpecs].map((spec) => resolveRuntimeSignal(simulation.blocks, spec))
  } catch (error) {
    throw new TestbenchError(
      `工况「${scenario.id}」：${error instanceof Error ? error.message : String(error)}`,
    )
  }

  let collected: ScenarioSeries
  try {
    collected = collectSeries(simulation, targetTicks, resolved, scheduler)
    if (scheduler) {
      for (const item of scheduler.getSummary().items) {
        const time = item.effectiveTick / simulation.tickRate
        const existing = collected.eventTimes.get(item.id)
        if (existing === undefined || time < existing) {
          collected.eventTimes.set(item.id, time)
        }
      }
    }
  } catch (error) {
    if (error instanceof SimulationError) {
      return {
        crossValues: new Map(),
        warnings: [],
        result: {
          id: scenario.id,
          ...(scenario.name ? { name: scenario.name } : {}),
          ticks: simulation.tick,
          time: simulation.tick / simulation.tickRate,
          tickRate: simulation.tickRate,
          passed: false,
          score: 0,
          metrics: [],
          violations: [],
          events: scheduler?.getSummary() ?? { ...EMPTY_EVENT_SUMMARY },
          error: error.message,
          errorKind: 'runtime',
          runtimeError: error.details,
        },
      }
    }
    throw error
  }

  const totalTime = targetTicks / tickRate
  const metrics: MetricResult[] = []
  const violations: MetricViolation[] = []
  const warnings: EvaluationWarning[] = []
  let totalWeight = 0
  let passedWeight = 0
  for (const { metric, index } of singleMetrics) {
    const evaluated = evaluateMetric(
      metric,
      index,
      collected,
      totalTime,
      resolveSignal,
      project.signals,
    )
    metrics.push(evaluated.result)
    totalWeight += evaluated.result.weight
    if (evaluated.result.passed) {
      passedWeight += evaluated.result.weight
    }
    for (const violation of evaluated.violations) {
      violations.push({ ...violation, scenarioId: scenario.id })
    }
    if (evaluated.warning) {
      warnings.push({
        scenarioId: scenario.id,
        metricId: evaluated.result.id,
        message: evaluated.warning,
      })
    }
  }

  const crossValues = new Map<string, CrossSideValue>()
  for (const request of crossRequests) {
    const resolution = resolveMetricWindow(request.metric, collected, totalTime, resolveSignal)
    if (resolution.warning) {
      warnings.push({
        scenarioId: scenario.id,
        metricId: metricIdOf(request.metric, request.metricIndex),
        message: resolution.warning,
      })
    }
    if (!resolution.window) {
      crossValues.set(request.key, {
        value: null,
        note: resolution.note ?? '测量窗口为空',
      })
      continue
    }
    const values = pickValues(collected, resolveSignal(request.spec), resolution.window.indices)
    const value = aggregateValues(values, request.metric.aggregate ?? 'final')
    crossValues.set(
      request.key,
      value === null ? { value: null, note: '窗口内没有有效数值' } : { value },
    )
  }

  const passed = violations.length === 0
  const score = passed ? 100 : totalWeight > 0 ? roundScore((passedWeight / totalWeight) * 100) : 0
  return {
    crossValues,
    warnings,
    result: {
      id: scenario.id,
      ...(scenario.name ? { name: scenario.name } : {}),
      ticks: simulation.tick,
      time: simulation.tick / simulation.tickRate,
      tickRate: simulation.tickRate,
      passed,
      score,
      metrics,
      violations,
      events: scheduler?.getSummary() ?? { ...EMPTY_EVENT_SUMMARY },
    },
  }
}

function evaluateCrossMetric(
  metric: TestbenchMetric,
  index: number,
  scenarioData: Map<string, Map<string, CrossSideValue>>,
): { result: MetricResult; violations: MetricViolation[] } {
  const id = metricIdOf(metric, index)
  const signalLabel = metricSignalLabel(metric)
  const weight = metric.weight ?? 1
  const scenarioA = metric.scenarioA ?? ''
  const scenarioB = metric.scenarioB ?? ''
  const dataA = scenarioData.get(scenarioA)?.get(`${id}:A`)
  const dataB = scenarioData.get(scenarioB)?.get(`${id}:B`)
  const valueA = dataA?.value ?? null
  const valueB = dataB?.value ?? null
  let value: number | null = null
  let note: string | undefined
  if (valueA === null || valueB === null) {
    note = dataA?.note ?? dataB?.note ?? '依赖工况未产生有效统计值'
  } else {
    switch (metric.type) {
      case 'scenarioDifference':
        value = valueA - valueB
        break
      case 'scenarioRatio':
        if (valueB === 0) {
          note = '工况 B 统计值为 0，无法计算比值'
        } else {
          value = valueA / valueB
        }
        break
      case 'scenarioErrorPercent': {
        const reference = metric.relativeTo === 'A' ? valueA : valueB
        if (reference === 0) {
          note = `参考工况 ${metric.relativeTo === 'A' ? scenarioA : scenarioB} 统计值为 0，无法计算相对误差`
        } else {
          value = (Math.abs(valueA - valueB) / Math.abs(reference)) * 100
        }
        break
      }
      default:
        note = `未知跨工况指标类型 ${String(metric.type)}`
    }
  }
  if (value !== null && !Number.isFinite(value)) {
    value = null
    note = '跨工况计算结果非有限'
  }
  const details = {
    scenarioA,
    scenarioB,
    valueA,
    valueB,
    aggregate: metric.aggregate ?? 'final',
    ...(metric.relativeTo ? { relativeTo: metric.relativeTo } : {}),
  }
  const violations: MetricViolation[] = []
  let passed = value !== null && Number.isFinite(value)
  let excess: number | null = passed ? 0 : null
  if (value === null || !Number.isFinite(value)) {
    violations.push({
      metricId: id,
      type: metric.type,
      signal: signalLabel,
      value: value ?? null,
      limit: 'value',
      bound: null,
      excess: null,
      reason: note ?? '无法计算指标',
      scenarioA,
      scenarioB,
    })
  } else {
    const checked = value
    if (metric.max !== undefined && checked > metric.max) {
      passed = false
      const overflow = checked - metric.max
      excess = (excess ?? 0) + overflow
      violations.push({
        metricId: id,
        type: metric.type,
        signal: signalLabel,
        value: checked,
        limit: 'max',
        bound: metric.max,
        excess: overflow,
        scenarioA,
        scenarioB,
      })
    }
    if (metric.min !== undefined && checked < metric.min) {
      passed = false
      const overflow = metric.min - checked
      excess = (excess ?? 0) + overflow
      violations.push({
        metricId: id,
        type: metric.type,
        signal: signalLabel,
        value: checked,
        limit: 'min',
        bound: metric.min,
        excess: overflow,
        scenarioA,
        scenarioB,
      })
    }
  }
  return {
    result: {
      id,
      type: metric.type,
      signal: signalLabel,
      scenarioA,
      scenarioB,
      valueA,
      valueB,
      value,
      unit: metric.unit,
      weight,
      ...(metric.min !== undefined ? { min: metric.min } : {}),
      ...(metric.max !== undefined ? { max: metric.max } : {}),
      passed,
      score: passed ? 1 : 0,
      excess,
      ...(note ? { note } : {}),
      details,
    },
    violations,
  }
}

export function evaluateProject(
  project: Project,
  testbench: TestbenchConfig,
  options: EvaluateProjectOptions = {},
): EvaluationResult {
  const scenarios: TestbenchScenario[] =
    testbench.scenarios && testbench.scenarios.length > 0
      ? testbench.scenarios
      : [{ id: 'default', ...(testbench.name ? { name: testbench.name } : {}) }]
  const results: ScenarioEvaluationResult[] = []
  const allViolations: MetricViolation[] = []
  const errors: EvaluationError[] = []
  const scenarioData = new Map<string, Map<string, CrossSideValue>>()
  let totalWeight = 0
  let passedWeight = 0
  let hasError = false
  let hasConfigError = false
  let hasRuntimeError = false
  let violationExcess = 0
  const warnings: EvaluationWarning[] = []
  for (const scenario of scenarios) {
    let result: ScenarioEvaluationResult
    try {
      const run = runScenario(project, testbench, scenario, options)
      result = run.result
      scenarioData.set(scenario.id, run.crossValues)
      warnings.push(...run.warnings)
    } catch (error) {
      if (!(error instanceof TestbenchError)) {
        throw error
      }
      result = {
        id: scenario.id,
        ...(scenario.name ? { name: scenario.name } : {}),
        ticks: 0,
        time: 0,
        tickRate: project.global.tickRate,
        passed: false,
        score: 0,
        metrics: [],
        violations: [],
        events: { ...EMPTY_EVENT_SUMMARY },
        error: error.message,
        errorKind: 'config',
      }
    }
    results.push(result)
    allViolations.push(...result.violations)
    if (result.error) {
      hasError = true
      const kind = result.errorKind ?? 'runtime'
      if (kind === 'config') {
        hasConfigError = true
      } else {
        hasRuntimeError = true
      }
      errors.push({
        scenarioId: result.id,
        kind,
        message: result.error,
      })
      continue
    }
    for (const metric of result.metrics) {
      totalWeight += metric.weight
      if (metric.passed) {
        passedWeight += metric.weight
      }
      if (typeof metric.excess === 'number') {
        violationExcess += metric.excess
      }
    }
  }

  const crossMetrics: MetricResult[] = []
  testbench.metrics.forEach((rawMetric, index) => {
    if (!crossScenarioMetricTypes.has(rawMetric.type)) {
      return
    }
    const metric = effectiveMetric(rawMetric, testbench)
    const evaluated = evaluateCrossMetric(metric, index, scenarioData)
    crossMetrics.push(evaluated.result)
    allViolations.push(...evaluated.violations)
    totalWeight += evaluated.result.weight
    if (evaluated.result.passed) {
      passedWeight += evaluated.result.weight
    }
    if (typeof evaluated.result.excess === 'number') {
      violationExcess += evaluated.result.excess
    }
  })

  const passed =
    !hasError && results.every((result) => result.passed) && crossMetrics.every((m) => m.passed)
  const score = hasError
    ? 0
    : passed
      ? 100
      : totalWeight > 0
        ? roundScore((passedWeight / totalWeight) * 100)
        : 0
  const failureKind: FailureKind = hasConfigError
    ? 'config'
    : hasRuntimeError
      ? 'runtime'
      : passed
        ? 'none'
        : 'metric'
  const failureMessage = errors[0]?.message
  return {
    ...(testbench.name || project.meta.name ? { name: testbench.name ?? project.meta.name } : {}),
    passed: failureKind === 'none',
    failureKind,
    ...(failureMessage ? { failureMessage } : {}),
    score,
    violationExcess: Number.isFinite(violationExcess) ? violationExcess : 0,
    scenarios: results,
    crossMetrics,
    violations: allViolations,
    errors,
    warnings,
  }
}
