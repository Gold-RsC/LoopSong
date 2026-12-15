import type { ScopeFrame } from './types'
import type { RuntimeBlock, StepArgs, TriggerGroupRuntime } from './runtime'
import { Scheduler } from './scheduler'

export type SimulationErrorPhase = 'update' | 'constexpr' | 'reset' | 'endTick' | 'params'

export interface SimulationErrorDetails {
  blockId?: string
  blockName?: string
  blockType?: string
  portId?: string
  tick?: number
  time?: number
  value?: number
  phase?: SimulationErrorPhase
  inputs?: Record<string, number>
  params?: Record<string, unknown>
  cause?: string
}

export class SimulationError extends Error {
  readonly details: SimulationErrorDetails

  constructor(message: string, details: SimulationErrorDetails = {}) {
    super(message)
    this.name = 'SimulationError'
    this.details = details
  }
}

function describeValue(value: number): string {
  if (Number.isNaN(value)) {
    return 'NaN'
  }
  if (value === Number.POSITIVE_INFINITY) {
    return '+Infinity'
  }
  if (value === Number.NEGATIVE_INFINITY) {
    return '-Infinity'
  }
  return String(value)
}

function formatNumber(value: number): string {
  if (!Number.isFinite(value)) {
    return describeValue(value)
  }
  if (value === 0) {
    return '0'
  }
  const magnitude = Math.abs(value)
  if (magnitude >= 1e6 || magnitude < 1e-4) {
    return value.toExponential(3)
  }
  return String(Number(value.toPrecision(6)))
}

function formatTime(time: number): string {
  if (time === 0) {
    return '0'
  }
  if (Math.abs(time) < 1e-3) {
    return time.toExponential(3)
  }
  return String(Number(time.toPrecision(6)))
}

function summarizeInputs(block: RuntimeBlock): {
  values: Record<string, number>
  text: string
} {
  const values: Record<string, number> = {}
  const parts: string[] = []
  for (let index = 0; index < block.inputPortIds.length; index += 1) {
    const port = block.inputPortIds[index] ?? `#${index}`
    const value = block.inputValues[index]
    values[port] = value
    parts.push(`${port}=${formatNumber(value)}${block.inputConnected[index] ? '' : '（未连接）'}`)
  }
  return { values, text: parts.join('、') }
}

function summarizeParams(params: Record<string, unknown>): {
  values: Record<string, unknown>
  text: string
} {
  const values: Record<string, unknown> = {}
  const parts: string[] = []
  for (const [key, value] of Object.entries(params)) {
    if (key === 'functionDefinition' || key === 'componentId') {
      continue
    }
    if (parts.length >= 8) {
      parts.push('…')
      break
    }
    if (typeof value === 'number') {
      values[key] = value
      parts.push(`${key}=${formatNumber(value)}`)
    } else if (typeof value === 'boolean') {
      values[key] = value
      parts.push(`${key}=${value ? 'true' : 'false'}`)
    } else if (typeof value === 'string') {
      values[key] = value
      parts.push(`${key}="${value.length > 30 ? `${value.slice(0, 30)}…` : value}"`)
    } else if (Array.isArray(value) && value.every((item) => typeof item === 'number')) {
      values[key] = value
      parts.push(`${key}=[${value.map((item) => formatNumber(item as number)).join(',')}]`)
    }
  }
  return { values, text: parts.join('、') }
}

/**
 * 单 tick 执行模型：
 * - 所有到期块按拓扑序执行一次，无环连线在同一 tick 内即时传播；
 * - 反馈环中的回边读取上一 tick 的值，避免无解代数环，同时保留离散反馈动态。
 */
export class Simulation {
  readonly blocks: RuntimeBlock[]
  readonly tickRate: number
  tick = 0
  /** 当前 tick 的可见输出值。 */
  private values: Float64Array
  /** 上一 tick 的输出快照，仅供反馈回边读取。 */
  private delayed: Float64Array
  private scheduler: Scheduler
  private executionOrder: RuntimeBlock[]
  private dueMask: Uint8Array
  private paramHandlers: Map<string, (patch: Record<string, unknown>) => void>
  private inputValueHandlers: Map<string, (inputValues: Record<string, number>) => void>
  private triggerGroups: Map<string, TriggerGroupRuntime>
  private gatedBlocks: RuntimeBlock[]
  private candidates: RuntimeBlock[] = []
  private executed: RuntimeBlock[] = []
  private activeGroups = new Map<string, boolean>()
  /** 按拓扑序排列的 constexpr 块；启动时求值一次。 */
  private constexprOrder: RuntimeBlock[]
  /** 上游参数变化后，下一 tick 重新折叠一次。 */
  private constexprDirty = false

  constructor(
    blocks: RuntimeBlock[],
    tickRate: number,
    paramHandlers = new Map<string, (patch: Record<string, unknown>) => void>(),
    triggerGroups: TriggerGroupRuntime[] = [],
    inputValueHandlers = new Map<string, (inputValues: Record<string, number>) => void>(),
  ) {
    this.blocks = blocks
    this.tickRate = tickRate
    this.paramHandlers = paramHandlers
    this.inputValueHandlers = inputValueHandlers
    this.triggerGroups = new Map(triggerGroups.map((group) => [group.id, group]))
    this.gatedBlocks = blocks.filter((block) => block.triggerGroups.length > 0)
    const signalCount = blocks.reduce((sum, block) => sum + block.outputValues.length, 0)
    this.values = new Float64Array(signalCount)
    this.delayed = new Float64Array(signalCount)
    this.scheduler = new Scheduler(blocks)
    this.executionOrder = [...blocks].sort(
      (left, right) => left.topoIndex - right.topoIndex || left.id.localeCompare(right.id),
    )
    for (let index = 0; index < this.executionOrder.length; index += 1) {
      this.executionOrder[index].topoIndex = index
    }
    this.constexprOrder = this.executionOrder.filter((block) => block.constexpr)
    this.dueMask = new Uint8Array(this.executionOrder.length)
    this.reset()
  }

  reset(): void {
    this.tick = 0
    this.values.fill(0)
    this.delayed.fill(0)
    this.activeGroups.clear()
    this.candidates.length = 0
    this.executed.length = 0
    this.constexprDirty = false
    for (const block of this.blocks) {
      this.runBlockReset(block)
      for (let index = 0; index < block.outputValues.length; index += 1) {
        const offset = block.outputOffsets[index]
        if (offset >= 0) {
          const value = block.initialOutputs[index]
          this.values[offset] = value
          this.delayed[offset] = value
        }
      }
    }
    this.evaluateConstexpr()
    this.scheduler.reset(this.blocks)
  }

  advance(count = 1): void {
    for (let index = 0; index < count; index += 1) {
      this.stepOnce()
    }
  }

  updateParams(blockId: string, patch: Record<string, unknown>): void {
    if (this.constexprOrder.length > 0) {
      this.constexprDirty = true
    }
    const handler = this.paramHandlers.get(blockId)
    if (handler) {
      handler(patch)
      return
    }
    const block = this.blocks.find((candidate) => candidate.id === blockId)
    if (!block) {
      return
    }
    block.params = { ...block.params, ...patch }
    try {
      block.onParamsChanged?.(block.params)
    } catch (error) {
      if (error instanceof SimulationError) {
        throw error
      }
      throw this.createBlockFailure(block, error, 'params')
    }
  }

  /** 运行中更新未连接输入端口的直接设定常数；已接线端口忽略设定值。 */
  updateInputValues(blockId: string, inputValues: Record<string, number>): void {
    if (this.constexprOrder.length > 0) {
      this.constexprDirty = true
    }
    const handler = this.inputValueHandlers.get(blockId)
    if (handler) {
      handler(inputValues)
      return
    }
    const block = this.blocks.find((candidate) => candidate.id === blockId)
    if (!block) {
      return
    }
    for (let index = 0; index < block.inputPortIds.length; index += 1) {
      const portId = block.inputPortIds[index]
      const wired = (block.inputSources[index] ?? -1) >= 0
      const hasExplicit =
        inputValues != null && Object.prototype.hasOwnProperty.call(inputValues, portId)
      const raw = hasExplicit
        ? inputValues[portId]
        : block.inputFallbackHasDefault[index]
          ? block.inputFallbackDefaults[index]
          : undefined
      const active =
        (block.inputFallbackAllowed[index] ?? true) &&
        !wired &&
        typeof raw === 'number' &&
        Number.isFinite(raw)
      block.inputFallbackActive[index] = active
      block.inputFallbacks[index] = active ? (raw as number) : 0
      block.inputConnected[index] = wired || active
    }
  }

  getScopeFrames(): ScopeFrame[] {
    const frames: ScopeFrame[] = []
    for (const block of this.blocks) {
      if (block.getScopeFrame) {
        const frame = block.getScopeFrame()
        if (frame) {
          frames.push(frame)
        }
      }
    }
    return frames
  }

  getScopeCsv(scopeId: string): string | null {
    const block = this.blocks.find((candidate) => candidate.id === scopeId)
    return block?.getScopeCsv?.() ?? null
  }

  getLiveParams(): Record<string, Record<string, number>> {
    const result: Record<string, Record<string, number>> = {}
    for (const block of this.blocks) {
      const values = block.getLiveParams?.()
      if (values) {
        result[block.id] = values
      }
    }
    return result
  }

  private readInputs(block: RuntimeBlock): void {
    const inputs = block.inputValues
    for (let index = 0; index < inputs.length; index += 1) {
      const source = block.inputSources[index]
      if (source < 0) {
        inputs[index] = block.inputFallbackActive[index] ? block.inputFallbacks[index] : 0
      } else {
        inputs[index] = block.inputDelayed[index] ? this.delayed[source] : this.values[source]
      }
    }
  }

  private createStepArgs(block: RuntimeBlock, time: number): StepArgs {
    return {
      tick: this.tick,
      time,
      dt: block.continuous ? 1 / this.tickRate : block.trigger.period / this.tickRate,
      tickRate: this.tickRate,
      inputs: block.inputValues,
      connected: block.inputConnected,
    }
  }

  private createBlockFailure(
    block: RuntimeBlock,
    error: unknown,
    phase: SimulationErrorPhase,
  ): SimulationError {
    const cause = error instanceof Error ? error.message : String(error)
    const inputs = summarizeInputs(block)
    const params = summarizeParams(block.params)
    const phaseLabel =
      phase === 'constexpr'
        ? '常量表达式求值'
        : phase === 'reset'
          ? '复位'
          : phase === 'endTick'
            ? 'tick 末采样'
            : phase === 'params'
              ? '参数更新'
              : '执行'
    let message = `仿真在 tick ${this.tick}（t=${formatTime(this.tick / this.tickRate)} s）停止：元件「${block.name}」（${block.type}，id=${block.id}）${phaseLabel}失败：${cause}。`
    if (inputs.text) {
      message += ` 输入：${inputs.text}。`
    }
    if (params.text) {
      message += ` 参数：${params.text}。`
    }
    return new SimulationError(message, {
      blockId: block.id,
      blockName: block.name,
      blockType: block.type,
      tick: this.tick,
      time: this.tick / this.tickRate,
      phase,
      inputs: inputs.values,
      params: params.values,
      cause,
    })
  }

  private createNonFiniteError(
    block: RuntimeBlock,
    portId: string,
    value: number,
  ): SimulationError {
    const inputs = summarizeInputs(block)
    const params = summarizeParams(block.params)
    const inputLabel = block.constexpr ? '常量表达式元件' : '元件'
    let message = `仿真在 tick ${this.tick}（t=${formatTime(this.tick / this.tickRate)} s）停止：${inputLabel}「${block.name}」（${block.type}，id=${block.id}）的输出 ${portId} 为 ${describeValue(value)}。`
    if (inputs.text) {
      message += ` 输入：${inputs.text}。`
    }
    if (params.text) {
      message += ` 参数：${params.text}。`
    }
    message += ' 可能原因：除以 0、定义域外运算、数值溢出或反馈发散。'
    return new SimulationError(message, {
      blockId: block.id,
      blockName: block.name,
      blockType: block.type,
      portId,
      tick: this.tick,
      time: this.tick / this.tickRate,
      value,
      inputs: inputs.values,
      params: params.values,
    })
  }

  private runBlockReset(block: RuntimeBlock): void {
    try {
      block.reset()
    } catch (error) {
      if (error instanceof SimulationError) {
        throw error
      }
      throw this.createBlockFailure(block, error, 'reset')
    }
  }

  private runBlockStep(block: RuntimeBlock, args: StepArgs, phase: SimulationErrorPhase): void {
    try {
      block.step(args)
    } catch (error) {
      if (error instanceof SimulationError) {
        throw error
      }
      throw this.createBlockFailure(block, error, phase)
    }
  }

  private runBlockEndTick(block: RuntimeBlock, args: StepArgs): void {
    if (!block.endTick) {
      return
    }
    try {
      block.endTick(args)
    } catch (error) {
      if (error instanceof SimulationError) {
        throw error
      }
      throw this.createBlockFailure(block, error, 'endTick')
    }
  }

  private checkAndWriteOutputs(block: RuntimeBlock): void {
    for (let index = 0; index < block.outputValues.length; index += 1) {
      const value = block.outputValues[index]
      if (!Number.isFinite(value)) {
        throw this.createNonFiniteError(block, block.outputPortIds[index] ?? `#${index}`, value)
      }
      const offset = block.outputOffsets[index]
      if (offset >= 0) {
        this.values[offset] = value
      }
    }
  }

  /**
   * 按拓扑序重新计算所有 constexpr 块。
   * 启动时调用一次；运行中上游参数变化后，在下一 tick 常数源更新完毕时再调用。
   */
  private evaluateConstexpr(): void {
    this.constexprDirty = false
    if (this.constexprOrder.length === 0) {
      return
    }
    const time = this.tick / this.tickRate
    for (const block of this.constexprOrder) {
      this.readInputs(block)
      this.runBlockStep(block, this.createStepArgs(block, time), 'constexpr')
      this.checkAndWriteOutputs(block)
    }
    for (const block of this.constexprOrder) {
      for (let index = 0; index < block.outputValues.length; index += 1) {
        const offset = block.outputOffsets[index]
        if (offset >= 0) {
          this.delayed[offset] = this.values[offset]
        }
      }
    }
  }

  private isTriggerGroupActive(groupId: string): boolean {
    const cached = this.activeGroups.get(groupId)
    if (cached !== undefined) {
      return cached
    }
    const group = this.triggerGroups.get(groupId)
    let active = false
    if (group && group.sourceOffset >= 0) {
      const value = group.delayed
        ? this.delayed[group.sourceOffset]
        : this.values[group.sourceOffset]
      active = value >= 0.5
    }
    this.activeGroups.set(groupId, active)
    return active
  }

  private isBlockTriggered(block: RuntimeBlock): boolean {
    for (const groupId of block.triggerGroups) {
      if (!this.isTriggerGroupActive(groupId)) {
        return false
      }
    }
    return true
  }

  private stepOnce(): void {
    // 参数更新或上游变化后，先折叠常数表达式，再执行本 tick 的普通块与触发组。
    if (this.constexprDirty) {
      this.evaluateConstexpr()
    }
    const due = this.scheduler.popDue(this.tick)
    const time = this.tick / this.tickRate
    const hasGatedBlocks = this.gatedBlocks.length > 0

    let candidates: RuntimeBlock[] = due
    if (hasGatedBlocks) {
      this.candidates.length = 0
      for (const block of due) {
        this.candidates.push(block)
      }
      for (const block of this.gatedBlocks) {
        this.candidates.push(block)
      }
      candidates = this.candidates
    }
    candidates.sort(
      (left, right) => left.topoIndex - right.topoIndex || left.id.localeCompare(right.id),
    )

    this.activeGroups.clear()
    this.executed.length = 0
    for (const block of candidates) {
      if (block.constexpr) {
        continue
      }
      if (block.triggerGroups.length > 0 && !this.isBlockTriggered(block)) {
        continue
      }
      this.readInputs(block)
      this.runBlockStep(block, this.createStepArgs(block, time), 'update')
      this.checkAndWriteOutputs(block)
      this.executed.push(block)
    }

    // z⁻¹ 等块在本 tick 所有组合输出稳定后再采样输入，下一 tick 才输出。
    for (const block of this.executed) {
      if (!block.endTick) {
        continue
      }
      this.readInputs(block)
      this.runBlockEndTick(block, this.createStepArgs(block, time))
    }

    for (const block of due) {
      this.dueMask[block.topoIndex] = 0
    }
    this.delayed.set(this.values)
    this.tick += 1
    this.scheduler.reschedule(due)
  }
}
