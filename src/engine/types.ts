import type { ValidationIssue } from '../schema/validate'

export type RunMode = 'realtime' | 'max'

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
  }
}
