/** 参数层：命令行选项与运行时辅助类型定义。 */
import type { EventExecutionSummary } from '../../engine/events'
import type { RuntimeBlock } from '../../engine/runtime'
import type { SignalSummary } from '../../engine/signalSummary'
import type { EvaluationResult } from '../../engine/testbench'
import type { SimulationEvent } from '../../schema/events'
import type { SweepAxis } from './sweep'

export interface CliOptions {
  projectPath: string
  ticks?: number
  seconds?: number
  csvPath?: string
  jsonPath?: string
  signals: string[]
  scopeId?: string
  sampleEvery: number
  listSignals: boolean
  auditLayout: boolean
  autoLayout: boolean
  autolayoutOut?: string
  autolayoutWrite: boolean
  quiet: boolean
  overrides: string[]
  summary: boolean
  tracePath?: string
  traceTicks: number[]
  evaluate: boolean
  testbenchPath?: string
  sweepAxes: SweepAxis[]
  sweepAssignments: Array<Record<string, unknown>>
  inlineEvents: SimulationEvent[]
  eventsPath?: string
  validate: boolean
  checkPins: boolean
  checkOrder: boolean
  /** 仅 check order：覆盖工程的 orderPolicy 进行判定。 */
  orderPolicyOverride?: 'loose' | 'strict'
  /** check pins：存在任何空引脚（含提醒）即失败；check order：等同 --policy strict。 */
  strict: boolean
  listFunctions: boolean
  describeBlock?: string
  describeFunction?: string
  sweepTop?: number
  baselinePath?: string
  baselineTolerance?: number
  failOnRegression: boolean
  reportPath?: string
  traceFrom?: number
  traceTo?: number
  traceEvery?: number
  traceSignals: string[]
  traceMaxSnapshots?: number
}

export const DEFAULT_TRACE_MAX_SNAPSHOTS = 200

export interface SignalRef {
  key: string
  label: string
  block: RuntimeBlock
  portIndex: number
}

export interface SweepCandidate {
  index: number
  rank: number
  assignments: Record<string, unknown>
  ok: boolean
  passed?: boolean
  score?: number
  violationExcess?: number
  evaluation?: EvaluationResult
  signals?: Record<string, number>
  summary?: Record<string, SignalSummary>
  events?: EventExecutionSummary
  error?: string
  errorKind?: 'config' | 'runtime'
}
