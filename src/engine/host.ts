import * as Comlink from 'comlink'
import type { Project } from '../schema/project'
import type { ValidationIssue } from '../schema/validate'
import { compileProject } from './compile'
import { SimulationError, Simulation } from './simulation'
import type { CompileResult, DebugStepState, EngineStatus, RunMode, ScopeFrame } from './types'
import type { StartResult } from './api'

const STATUS_INTERVAL_MS = 100
const SCOPE_INTERVAL_MS = 33
const REALTIME_BUDGET_MS = 4
const MAX_MODE_BUDGET_MS = 8

export class EngineHost {
  private simulation: Simulation | null = null
  private running = false
  private tickRate = 20000
  private mode: RunMode = 'realtime'
  private overrunTicks = 0
  private tps = 0
  private error: string | null = null
  private errorIssue: ValidationIssue | null = null
  private timer: ReturnType<typeof setTimeout> | null = null
  private statusCallback: ((status: EngineStatus) => void) | null = null
  private scopeCallback: ((frames: ScopeFrame[]) => void) | null = null
  private wallStart = 0
  private tickStart = 0
  private lastStatusPublish = 0
  private lastScopePublish = 0
  private lastTpsTime = 0
  private lastTpsTick = 0
  private lastDebugStep: DebugStepState | null = null

  async load(project: Project): Promise<CompileResult> {
    this.stopLoop()
    this.lastDebugStep = null
    this.running = false
    this.overrunTicks = 0
    this.tps = 0
    this.error = null
    this.errorIssue = null
    this.tickRate = project.global.tickRate
    this.mode = project.global.mode

    try {
      const { simulation, issues } = compileProject(project)
      this.simulation = simulation
      if (!simulation) {
        this.error = issues.find((issue) => issue.severity === 'error')?.message ?? '工程编译失败'
      }
      this.publishStatus(true)
      this.publishScope()
      return { ok: Boolean(simulation), issues }
    } catch (error) {
      this.simulation = null
      this.error = error instanceof Error ? error.message : '工程编译失败'
      const details = error instanceof SimulationError ? error.details : undefined
      const issues = [
        {
          severity: 'error' as const,
          message: this.error,
          blockId: details?.blockId,
          ...(details ? { source: 'runtime' as const } : {}),
        },
      ]
      this.publishStatus(true)
      this.publishScope()
      return { ok: false, issues }
    }
  }

  async start(): Promise<StartResult> {
    if (!this.simulation) {
      return { ok: false, error: this.error ?? '工程尚未编译' }
    }
    if (this.running) {
      return { ok: true }
    }
    this.lastDebugStep = null
    this.running = true
    this.error = null
    this.errorIssue = null
    this.overrunTicks = 0
    const now = performance.now()
    this.wallStart = now
    this.tickStart = this.simulation.tick
    this.lastTpsTime = now
    this.lastTpsTick = this.simulation.tick
    this.tps = 0
    this.publishStatus(true)
    this.scheduleLoop(0)
    return { ok: true }
  }

  async pause(): Promise<void> {
    this.running = false
    this.stopLoop()
    this.publishStatus(true)
    this.publishScope()
  }

  async step(count: number): Promise<void> {
    if (!this.simulation) {
      return
    }
    this.lastDebugStep = null
    this.running = false
    this.stopLoop()
    this.error = null
    this.errorIssue = null
    try {
      this.simulation.advance(Math.max(1, Math.floor(count)))
    } catch (error) {
      this.handleSimulationError(error)
    }
    this.publishStatus(true)
    this.publishScope()
  }

  async reset(): Promise<void> {
    this.lastDebugStep = null
    this.running = false
    this.stopLoop()
    this.overrunTicks = 0
    this.tps = 0
    this.error = null
    this.errorIssue = null
    try {
      this.simulation?.reset()
    } catch (error) {
      this.handleSimulationError(error)
    }
    this.lastStatusPublish = 0
    this.lastScopePublish = 0
    this.publishStatus(true)
    this.publishScope()
  }

  async debugStep(): Promise<void> {
    if (!this.simulation) {
      return
    }
    this.running = false
    this.stopLoop()
    this.error = null
    this.errorIssue = null
    try {
      this.lastDebugStep = this.simulation.debugStep()
    } catch (error) {
      this.handleSimulationError(error)
      return
    }
    this.publishStatus(true)
    this.publishScope()
  }

  async clearDebug(): Promise<void> {
    if (this.lastDebugStep === null) {
      return
    }
    this.lastDebugStep = null
    this.publishStatus(true)
  }

  async updateParams(blockId: string, patch: Record<string, unknown>): Promise<void> {
    try {
      this.simulation?.updateParams(blockId, patch)
    } catch (error) {
      this.handleSimulationError(error)
    }
  }

  async updateInputValues(blockId: string, inputValues: Record<string, number>): Promise<void> {
    try {
      this.simulation?.updateInputValues(blockId, inputValues)
    } catch (error) {
      this.handleSimulationError(error)
    }
  }

  async updateFunctionInstanceInitArgs(
    moduleId: string,
    instanceId: string,
    initArgs: Record<string, unknown> | null,
  ): Promise<void> {
    try {
      this.simulation?.updateFunctionInstanceInitArgs(moduleId, instanceId, initArgs)
    } catch (error) {
      this.handleSimulationError(error)
    }
  }

  async subscribeStatus(callback: (status: EngineStatus) => void): Promise<void> {
    this.statusCallback = callback
    this.publishStatus(true)
  }

  async subscribeScope(callback: (frames: ScopeFrame[]) => void): Promise<void> {
    this.scopeCallback = callback
    this.publishScope()
  }

  async getScopeCsv(scopeId: string): Promise<string | null> {
    return this.simulation?.getScopeCsv(scopeId) ?? null
  }

  async resetProbeReading(blockId: string): Promise<void> {
    this.simulation?.resetProbeReading(blockId)
    this.publishStatus(true)
  }

  private scheduleLoop(delay: number): void {
    this.stopLoop()
    this.timer = setTimeout(this.loop, delay)
  }

  private stopLoop(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer)
      this.timer = null
    }
  }

  private loop = (): void => {
    this.timer = null
    const simulation = this.simulation
    if (!this.running || !simulation) {
      return
    }

    const now = performance.now()
    try {
      if (this.mode === 'realtime') {
        const target = this.tickStart + ((now - this.wallStart) / 1000) * this.tickRate
        const budgetEnd = now + REALTIME_BUDGET_MS
        let executed = 0
        while (simulation.tick < target) {
          simulation.advance()
          executed += 1
          if ((executed & 63) === 0 && performance.now() >= budgetEnd) {
            break
          }
        }
        const lag = target - simulation.tick
        if (lag > this.tickRate * 0.05) {
          this.overrunTicks = Math.max(this.overrunTicks, Math.round(lag))
        }
        this.scheduleLoop(4)
      } else {
        const budgetEnd = now + MAX_MODE_BUDGET_MS
        while (performance.now() < budgetEnd) {
          simulation.advance(256)
        }
        this.scheduleLoop(0)
      }
    } catch (error) {
      this.handleSimulationError(error)
      return
    }

    this.publishProgress(now)
  }

  private handleSimulationError(error: unknown): void {
    this.lastDebugStep = null
    this.running = false
    this.stopLoop()
    this.error =
      error instanceof SimulationError
        ? error.message
        : error instanceof Error
          ? error.message
          : '仿真运行错误'
    const details = error instanceof SimulationError ? error.details : undefined
    this.errorIssue = {
      severity: 'error',
      message: this.error,
      blockId: details?.blockId,
      source: 'runtime',
    }
    this.publishStatus(true)
    this.publishScope()
  }

  private publishProgress(now: number): void {
    if (now - this.lastStatusPublish >= STATUS_INTERVAL_MS) {
      this.updateTps(now)
      this.publishStatus()
      this.lastStatusPublish = now
    }
    if (now - this.lastScopePublish >= SCOPE_INTERVAL_MS) {
      this.publishScope()
      this.lastScopePublish = now
    }
  }

  private updateTps(now: number): void {
    const elapsed = now - this.lastTpsTime
    if (elapsed < 200) {
      return
    }
    const tick = this.simulation?.tick ?? 0
    this.tps = ((tick - this.lastTpsTick) / elapsed) * 1000
    this.lastTpsTick = tick
    this.lastTpsTime = now
  }

  private snapshot(): EngineStatus {
    const tick = this.simulation?.tick ?? 0
    return {
      running: this.running,
      compiled: Boolean(this.simulation),
      tick,
      time: tick / this.tickRate,
      tickRate: this.tickRate,
      mode: this.mode,
      tps: this.tps,
      overrunTicks: this.overrunTicks,
      error: this.error,
      errorIssue: this.errorIssue,
      liveParams: this.simulation?.getLiveParams() ?? {},
      frozenBlocks: [...(this.simulation?.getFrozenBlockIds() ?? [])],
      probeReadings: { ...(this.simulation?.getProbeReadings() ?? {}) },
      debugStep: this.lastDebugStep
        ? {
            ...this.lastDebugStep,
            outputs: { ...this.lastDebugStep.outputs },
            executedBlockIds: [...this.lastDebugStep.executedBlockIds],
          }
        : null,
      debugOutputs: this.lastDebugStep ? (this.simulation?.getAllOutputValues() ?? {}) : {},
    }
  }

  private publishStatus(force = false): boolean {
    if (!force && this.statusCallback === null) {
      return false
    }
    this.statusCallback?.(this.snapshot())
    return true
  }

  private publishScope(): void {
    if (!this.scopeCallback) {
      return
    }
    const frames = this.simulation?.getScopeFrames() ?? []
    const buffers: ArrayBuffer[] = []
    for (const frame of frames) {
      buffers.push(frame.time.buffer as ArrayBuffer)
      for (const channel of frame.channels) {
        buffers.push(channel.data.buffer as ArrayBuffer)
      }
    }
    this.scopeCallback(Comlink.transfer(frames, buffers))
  }
}
