import type { Project } from '../schema/project'
import type {
  TestbenchConfig,
  TestbenchMetric,
  TestbenchMetricType,
  TestbenchScenario,
} from '../schema/testbench'
import { referenceMetricTypes } from '../schema/testbench'
import { analyzeHarmonics } from '../scope/scopeAnalysis'
import { compileProject } from './compile'
import {
  EventConfigError,
  EventScheduler,
  type EventBatch,
  type EventExecutionSummary,
} from './events'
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

export interface EvaluationResult {
  name?: string
  passed: boolean
  failureKind: FailureKind
  failureMessage?: string
  score: number
  violationExcess: number
  scenarios: ScenarioEvaluationResult[]
  violations: MetricViolation[]
  errors: EvaluationError[]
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
  return { times, signals: arrays }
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
}

function computeMetricValue(
  metric: TestbenchMetric,
  series: ScenarioSeries,
  totalTime: number,
  resolveSignal: (spec: string) => string,
): ComputedMetric {
  const fromSeconds = metric.window?.fromSeconds ?? 0
  const toSeconds = metric.window?.toSeconds ?? totalTime
  if (toSeconds <= fromSeconds) {
    return { value: null, note: '测量窗口为空' }
  }
  const window = selectWindow(series, fromSeconds, toSeconds)
  if (!window) {
    return { value: null, note: '测量窗口内没有采样点' }
  }
  const signal = pickValues(series, resolveSignal(metric.signal), window.indices)
  const reference =
    metric.reference !== undefined
      ? referenceValues(
          series,
          typeof metric.reference === 'string' ? resolveSignal(metric.reference) : metric.reference,
          window.indices,
        )
      : null

  switch (metric.type) {
    case 'first':
      return { value: firstFinite(signal) }
    case 'final':
      return { value: lastFinite(signal) }
    case 'min':
    case 'max':
    case 'mean':
    case 'rms':
    case 'peakToPeak':
    case 'absoluteMax': {
      const stats = finiteStats(signal)
      if (!stats) {
        return { value: null, note: '窗口内没有有效数值' }
      }
      switch (metric.type) {
        case 'min':
          return { value: stats.min }
        case 'max':
          return { value: stats.max }
        case 'mean':
          return { value: stats.mean }
        case 'rms':
          return { value: stats.rms }
        case 'peakToPeak':
          return { value: stats.max - stats.min }
        case 'absoluteMax':
          return { value: Math.max(Math.abs(stats.min), Math.abs(stats.max)) }
        default:
          return { value: null }
      }
    }
    case 'thd': {
      if (metric.fundamentalHz === undefined) {
        return { value: null, note: '缺少 fundamentalHz' }
      }
      const analysis = analyzeHarmonics(window.times, signal, metric.fundamentalHz)
      if (!analysis || analysis.thdPercent === null) {
        return { value: null, note: '无法计算 THD（基波无效或采样不足）' }
      }
      return { value: analysis.thdPercent }
    }
    case 'rmsError':
    case 'maxAbsError':
    case 'meanError':
    case 'steadyStateError': {
      if (!reference) {
        return { value: null, note: '缺少 reference' }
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
        if (magnitude > maxAbs) maxAbs = magnitude
      }
      if (count === 0) {
        return { value: null, note: '窗口内没有有效数值' }
      }
      switch (metric.type) {
        case 'rmsError':
          return { value: Math.sqrt(Math.max(0, sumSquares / count)) }
        case 'maxAbsError':
          return { value: maxAbs }
        case 'meanError':
          return { value: sum / count }
        case 'steadyStateError':
          return { value: Math.abs(sum / count) }
        default:
          return { value: null }
      }
    }
    case 'overshoot': {
      if (!reference) {
        return { value: null, note: '缺少 reference' }
      }
      const pair = resolveTargetPair(metric, signal, reference)
      const stats = finiteStats(signal)
      if (!pair || !stats) {
        return { value: null, note: '窗口内没有有效数值' }
      }
      if (Math.abs(pair.delta) <= 1e-12) {
        return { value: 0, note: '阶跃幅度为 0' }
      }
      const excess =
        pair.delta > 0 ? Math.max(0, stats.max - pair.target) : Math.max(0, pair.target - stats.min)
      return { value: (excess / Math.abs(pair.delta)) * 100 }
    }
    case 'riseTime': {
      if (!reference) {
        return { value: null, note: '缺少 reference' }
      }
      const pair = resolveTargetPair(metric, signal, reference)
      if (!pair) {
        return { value: null, note: '窗口内没有有效数值' }
      }
      if (Math.abs(pair.delta) <= 1e-12) {
        return { value: 0, note: '阶跃幅度为 0' }
      }
      const rising = pair.delta > 0
      const level10 = pair.initial + 0.1 * pair.delta
      const level90 = pair.initial + 0.9 * pair.delta
      const first = findCrossing(window.times, signal, 1, level10, rising)
      if (!first) {
        return { value: null, note: '信号未到达 10% 阶跃位置' }
      }
      const second = findCrossing(window.times, signal, first.index, level90, rising)
      if (!second) {
        return { value: null, note: '信号未到达 90% 阶跃位置' }
      }
      const value = second.time - first.time
      return { value: Math.max(0, value) }
    }
    case 'settlingTime': {
      if (!reference) {
        return { value: null, note: '缺少 reference' }
      }
      const pair = resolveTargetPair(metric, signal, reference)
      if (!pair) {
        return { value: null, note: '窗口内没有有效数值' }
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
        return { value: 0 }
      }
      if (lastOutside >= signal.length - 1) {
        return { value: null, note: '信号在窗口结束前未进入误差带' }
      }
      return { value: window.times[lastOutside + 1] }
    }
    default:
      return { value: null, note: `未知指标类型 ${String(metric.type)}` }
  }
}

function defaultUnit(type: TestbenchMetricType): string | undefined {
  if (type === 'riseTime' || type === 'settlingTime') {
    return 's'
  }
  if (type === 'overshoot' || type === 'thd') {
    return '%'
  }
  return undefined
}

function evaluateMetric(
  metric: TestbenchMetric,
  index: number,
  series: ScenarioSeries,
  totalTime: number,
  resolveSignal: (spec: string) => string,
): { result: MetricResult; violations: MetricViolation[] } {
  const id = metric.id ?? `${metric.type}:${metric.signal}#${index + 1}`
  const weight = metric.weight ?? 1
  const computed = computeMetricValue(metric, series, totalTime, resolveSignal)
  const value = computed.value
  const violations: MetricViolation[] = []
  const finite = value !== null && Number.isFinite(value)
  let passed = finite
  let excess: number | null = finite ? 0 : null

  if (!finite) {
    violations.push({
      metricId: id,
      type: metric.type,
      signal: metric.signal,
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
        signal: metric.signal,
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
        signal: metric.signal,
        value,
        limit: 'min',
        bound: metric.min,
        excess: overflow,
      })
    }
  }

  return {
    result: {
      id,
      type: metric.type,
      signal: metric.signal,
      ...(resolveSignal(metric.signal) !== metric.signal
        ? { resolvedSignal: resolveSignal(metric.signal) }
        : {}),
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
    },
    violations,
  }
}

function runScenario(
  baseProject: Project,
  testbench: TestbenchConfig,
  scenario: TestbenchScenario,
  options: EvaluateProjectOptions,
): ScenarioEvaluationResult {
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
      scheduler = new EventScheduler({ project, simulation, origins, batches: eventBatches })
    } catch (error) {
      if (error instanceof EventConfigError) {
        throw new TestbenchError(`工况「${scenario.id}」事件配置错误：${error.message}`)
      }
      throw error
    }
  }

  const resolveSignal = (spec: string): string => resolveSignalSpec(project, spec)
  const signalSpecs = new Set<string>()
  for (const metric of testbench.metrics) {
    signalSpecs.add(resolveSignal(metric.signal))
    if (typeof metric.reference === 'string' && referenceMetricTypes.has(metric.type)) {
      signalSpecs.add(resolveSignal(metric.reference))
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
  } catch (error) {
    if (error instanceof SimulationError) {
      return {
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
      }
    }
    throw error
  }

  const totalTime = targetTicks / tickRate
  const metrics: MetricResult[] = []
  const violations: MetricViolation[] = []
  let totalWeight = 0
  let passedWeight = 0
  testbench.metrics.forEach((metric, index) => {
    const evaluated = evaluateMetric(metric, index, collected, totalTime, resolveSignal)
    metrics.push(evaluated.result)
    totalWeight += evaluated.result.weight
    if (evaluated.result.passed) {
      passedWeight += evaluated.result.weight
    }
    for (const violation of evaluated.violations) {
      violations.push({ ...violation, scenarioId: scenario.id })
    }
  })
  const passed = violations.length === 0
  const score = passed ? 100 : totalWeight > 0 ? roundScore((passedWeight / totalWeight) * 100) : 0
  return {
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
  let totalWeight = 0
  let passedWeight = 0
  let hasError = false
  let hasConfigError = false
  let hasRuntimeError = false
  let violationExcess = 0
  for (const scenario of scenarios) {
    let result: ScenarioEvaluationResult
    try {
      result = runScenario(project, testbench, scenario, options)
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
  const passed = !hasError && results.every((result) => result.passed)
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
    violations: allViolations,
    errors,
  }
}
