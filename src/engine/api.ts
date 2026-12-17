import type { Project } from '../schema/project'
import type { CompileResult, EngineStatus, ScopeFrame } from './types'

export interface StartResult {
  ok: boolean
  error?: string
}

export interface EngineApi {
  load(project: Project): Promise<CompileResult>
  start(): Promise<StartResult>
  pause(): Promise<void>
  step(count: number): Promise<void>
  debugStep(): Promise<void>
  clearDebug(): Promise<void>
  reset(): Promise<void>
  updateParams(blockId: string, patch: Record<string, unknown>): Promise<void>
  updateInputValues(blockId: string, inputValues: Record<string, number>): Promise<void>
  updateFunctionInstanceInitArgs(
    moduleId: string,
    instanceId: string,
    initArgs: Record<string, unknown> | null,
  ): Promise<void>
  subscribeStatus(callback: (status: EngineStatus) => void): Promise<void>
  subscribeScope(callback: (frames: ScopeFrame[]) => void): Promise<void>
  getScopeCsv(scopeId: string): Promise<string | null>
  resetProbeReading(blockId: string): Promise<void>
}
