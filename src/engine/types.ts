import type { ValidationIssue } from '../schema/validate'

export type RunMode = 'realtime' | 'max'

export interface DebugStepState {
  /** 正在演示的 tick（完成最后一块后为该 tick 的编号，status.tick 已递增） */
  tick: number
  /** 当前执行到本 tick 的第几块（从 1 开始） */
  index: number
  /** 本 tick 需要按拓扑序执行的块数 */
  total: number
  blockId: string
  blockName: string
  blockType: string
  /** 该块本 tick 是否因触发为低冻结 */
  frozen: boolean
  /** 是否已执行完本 tick 的最后一块 */
  tickCompleted: boolean
  /** 该块本次产生的输出端口值 */
  outputs: Record<string, number>
  /** 输出端口显示名（端口 id → 显示名） */
  outputLabels: Record<string, string>
  /** 本 tick 已按拓扑序执行过的运行时块 id */
  executedBlockIds: string[]
}

export interface EngineStatus {
  running: boolean
  compiled: boolean
  tick: number
  time: number
  tickRate: number
  mode: RunMode
  tps: number
  overrunTicks: number
  error: string | null
  /** 运行时错误的结构化诊断；编译错误仍通过 issues 传递。 */
  errorIssue: ValidationIssue | null
  liveParams: Record<string, Record<string, number>>
  /** 最近一个 tick 因触发为低而冻结的运行时块 id（用于界面展示“不读取数据”）。 */
  frozenBlocks: string[]
  /** 数显笔等测量元件的当前读数；键为运行时块 id。 */
  probeReadings: Record<string, ProbeReading>
  /** 调试单步最近一步的状态；null 表示当前未处于调试单步演示。 */
  debugStep: DebugStepState | null
  /** 调试单步状态下的最新输出快照（键为运行时块 id）。 */
  debugOutputs: Record<string, Record<string, number>>
}

export interface ProbeReading {
  value: number
  min: number
  max: number
  average: number
  rms: number
}

export interface ScopeChannelFrame {
  portId: string
  data: Float32Array
}

export interface ScopeFrame {
  scopeId: string
  time: Float32Array
  channels: ScopeChannelFrame[]
  triggered: boolean
}

export interface CompileResult {
  ok: boolean
  issues: ValidationIssue[]
}

export function idleStatus(tickRate = 20000, mode: RunMode = 'realtime'): EngineStatus {
  return {
    running: false,
    compiled: false,
    tick: 0,
    time: 0,
    tickRate,
    mode,
    tps: 0,
    overrunTicks: 0,
    error: null,
    errorIssue: null,
    liveParams: {},
    frozenBlocks: [],
    probeReadings: {},
    debugStep: null,
    debugOutputs: {},
  }
}
