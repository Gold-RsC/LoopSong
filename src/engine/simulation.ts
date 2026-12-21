import type { DebugStepState, ProbeReading, ScopeFrame } from './types'
import type { RuntimeBlock, StepArgs } from './runtime'
import type { SimulationTraceSink } from './trace'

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
 * - 根作用域（未接 __trigger）的块按拓扑序每 tick 执行一次；
 * - 接入 __trigger 的块按触发作用域门控：所有门控触发信号（含外层组件作用域与
 *   自身触发来源）有效（≥ 0.5）时执行，否则冻结并保持数据输出；
 * - 实际执行的块输出 __done=1，冻结块 __done=0，供下游作用域继续传递；
 * - 冻结块不执行 step、不读取输入，触发语义输出清零，数据 / bool 输出保留上一拍；
 * - 无环连线在同一 tick 内即时传播，纯数据反馈回边读取上一 tick 的值。
 */
export class Simulation {
  readonly blocks: RuntimeBlock[]
  readonly tickRate: number
  tick = 0
  /** 当前 tick 的可见输出值。 */
  private values: Float64Array
  /** 上一 tick 的输出快照，仅供反馈回边读取。 */
  private delayed: Float64Array
  private executionOrder: RuntimeBlock[]
  private paramHandlers: Map<string, (patch: Record<string, unknown>) => void>
  private inputValueHandlers: Map<string, (inputValues: Record<string, number>) => void>
  private onFunctionInstanceUpdate?: (
    moduleId: string,
    instanceId: string,
    initArgs: Record<string, unknown> | null,
  ) => void
  private executed: RuntimeBlock[] = []
  /** 按拓扑序排列的 constexpr 块；启动时求值一次。 */
  private constexprOrder: RuntimeBlock[]
  /** 上游参数变化后，下一 tick 重新折叠一次。 */
  private constexprDirty = false
  /** 最近一个 tick 因触发门控为低而冻结（不执行、不读取输入）的运行时块 id。 */
  private lastFrozenBlockIds: string[] = []
  /** 非 constexpr 的可调度块（按拓扑序），调试单步按此顺序逐块执行。 */
  private scheduledOrder: RuntimeBlock[]
  /** 调试单步在当前 tick 内的下一个块下标；null 表示当前不在 tick 中途。 */
  private debugCursor: number | null = null
  /** 调试单步当前 tick 已按拓扑序执行过的运行时块 id。 */
  private debugExecutedIds: string[] = []

  constructor(
    blocks: RuntimeBlock[],
    tickRate: number,
    paramHandlers = new Map<string, (patch: Record<string, unknown>) => void>(),
    inputValueHandlers = new Map<string, (inputValues: Record<string, number>) => void>(),
    private readonly onRuntimeReset?: () => void,
    onFunctionInstanceUpdate?: (
      moduleId: string,
      instanceId: string,
      initArgs: Record<string, unknown> | null,
    ) => void,
    private readonly traceSink?: SimulationTraceSink,
  ) {
    this.blocks = blocks
    this.tickRate = tickRate
    this.paramHandlers = paramHandlers
    this.inputValueHandlers = inputValueHandlers
    this.onFunctionInstanceUpdate = onFunctionInstanceUpdate
    const signalCount = blocks.reduce((sum, block) => sum + block.outputValues.length, 0)
    this.values = new Float64Array(signalCount)
    this.delayed = new Float64Array(signalCount)
    this.executionOrder = [...blocks].sort(
      (left, right) => left.topoIndex - right.topoIndex || left.id.localeCompare(right.id),
    )
    for (let index = 0; index < this.executionOrder.length; index += 1) {
      this.executionOrder[index].topoIndex = index
    }
    this.constexprOrder = this.executionOrder.filter((block) => block.constexpr)
    this.scheduledOrder = this.executionOrder.filter((block) => !block.constexpr)
    this.reset()
  }

  reset(): void {
    this.onRuntimeReset?.()
    this.lastFrozenBlockIds = []
    this.debugCursor = null
    this.debugExecutedIds = []
    this.tick = 0
    this.values.fill(0)
    this.delayed.fill(0)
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
  }

  advance(count = 1): void {
    if (count <= 0) {
      return
    }
    let remaining = count
    if (this.debugCursor !== null) {
      // 若上一 tick 正处在调试单步中途，先补完该 tick（计作一步）。
      this.finishPartialDebugTick()
      remaining -= 1
    }
    for (let index = 0; index < remaining; index += 1) {
      this.stepOnce()
    }
  }

  /**
   * 调试单步：按拓扑序执行当前 tick 内的下一个元件（或冻结跳过），返回该块状态。
   * 最后一块执行完后完成本 tick（delayed 快照、endTick、tick+1）。
   */
  debugStep(): DebugStepState | null {
    if (this.scheduledOrder.length === 0) {
      return null
    }
    const tickNumber = this.tick
    if (this.debugCursor === null) {
      this.beginTick()
      this.debugCursor = 0
      this.debugExecutedIds = []
    }
    const cursor = this.debugCursor
    const block = this.scheduledOrder[cursor] as RuntimeBlock
    const time = this.tick / this.tickRate
    const executed = this.executeScheduledBlock(block, time)
    this.debugExecutedIds.push(block.id)
    const nextIndex = cursor + 1
    const tickCompleted = nextIndex >= this.scheduledOrder.length
    if (tickCompleted) {
      this.finalizeTick(time)
      this.debugCursor = null
    } else {
      this.debugCursor = nextIndex
    }
    const outputs: Record<string, number> = {}
    const outputLabels: Record<string, string> = {}
    for (let index = 0; index < block.outputPortIds.length; index += 1) {
      const portId = block.outputPortIds[index]
      if (portId !== undefined) {
        outputs[portId] = block.outputValues[index] ?? 0
        outputLabels[portId] = block.outputPortLabels[index] ?? portId
      }
    }
    return {
      tick: tickNumber,
      index: cursor + 1,
      total: this.scheduledOrder.length,
      blockId: block.id,
      blockName: block.name,
      blockType: block.type,
      frozen: !executed,
      tickCompleted,
      outputs,
      outputLabels,
      executedBlockIds: [...this.debugExecutedIds],
    }
  }

  /** 当前所有运行时块的输出端口值（调试单步展示用）。 */
  getAllOutputValues(): Record<string, Record<string, number>> {
    const result: Record<string, Record<string, number>> = {}
    for (const block of this.blocks) {
      const values: Record<string, number> = {}
      for (let index = 0; index < block.outputPortIds.length; index += 1) {
        const portId = block.outputPortIds[index]
        if (portId !== undefined) {
          values[portId] = block.outputValues[index] ?? 0
        }
      }
      result[block.id] = values
    }
    return result
  }

  /** 更新函数对象实例的 init 参数并丢弃该实例缓存，不重置 tick。 */
  updateFunctionInstanceInitArgs(
    moduleId: string,
    instanceId: string,
    initArgs: Record<string, unknown> | null,
  ): void {
    this.onFunctionInstanceUpdate?.(moduleId, instanceId, initArgs)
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

  getFrozenBlockIds(): readonly string[] {
    return this.lastFrozenBlockIds
  }

  /** 按拓扑序排列的非 constexpr 可调度块（每 tick 实际执行顺序）。 */
  getScheduledOrder(): RuntimeBlock[] {
    return [...this.scheduledOrder]
  }

  /** 按拓扑序排列的 constexpr 块（启动与上游参数变化时求值）。 */
  getConstexprOrder(): RuntimeBlock[] {
    return [...this.constexprOrder]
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

  resetProbeReading(blockId: string): void {
    const block = this.blocks.find((candidate) => candidate.id === blockId)
    block?.resetProbeReading?.()
  }

  getProbeReadings(): Record<string, ProbeReading> {
    const result: Record<string, ProbeReading> = {}
    for (const block of this.blocks) {
      const reading = block.getProbeReading?.()
      if (reading) {
        result[block.id] = reading
      }
    }
    return result
  }

  /** 读取某个运行时块当前 tick 的输出端口值（教学演示与调试用）。 */
  getOutputValue(blockId: string, portId: string): number | undefined {
    const block = this.blocks.find((candidate) => candidate.id === blockId)
    if (!block) {
      return undefined
    }
    const index = block.outputPortIds.indexOf(portId)
    if (index < 0) {
      return undefined
    }
    return block.outputValues[index]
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
      dt: 1 / this.tickRate,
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

  private isBlockTriggered(block: RuntimeBlock): boolean {
    for (const gateOffset of block.scopeGates) {
      if (gateOffset < 0 || this.values[gateOffset] < 0.5) {
        return false
      }
    }
    return true
  }

  /**
   * 冻结块：不执行、不读取输入；数据 / bool 输出保留上一拍，
   * 触发语义输出（含 __done）清零，避免残留高电平继续驱动下游作用域。
   */
  private freezeBlockOutputs(block: RuntimeBlock): void {
    for (const index of block.triggerOutputIndices) {
      block.outputValues[index] = 0
      const offset = block.outputOffsets[index]
      if (offset >= 0) {
        this.values[offset] = 0
      }
    }
  }

  private beginTick(): void {
    // 参数更新或上游变化后，先折叠常数表达式，再执行本 tick 的普通块与触发体。
    if (this.constexprDirty) {
      this.evaluateConstexpr()
    }
    this.executed.length = 0
    this.lastFrozenBlockIds = []
  }

  private executeScheduledBlock(block: RuntimeBlock, time: number): boolean {
    if (block.scopeGates.length > 0 && !this.isBlockTriggered(block)) {
      this.lastFrozenBlockIds.push(block.id)
      this.freezeBlockOutputs(block)
      if (this.traceSink) {
        const gates = block.scopeGates.map((offset) => (offset >= 0 ? this.values[offset] : 0))
        this.traceSink.onBlock(this.tick, time, block, false, gates)
      }
      return false
    }
    this.readInputs(block)
    this.runBlockStep(block, this.createStepArgs(block, time), 'update')
    if (block.doneOutputIndex >= 0) {
      block.outputValues[block.doneOutputIndex] = 1
    }
    this.checkAndWriteOutputs(block)
    this.executed.push(block)
    if (this.traceSink) {
      const gates = block.scopeGates.map((offset) => (offset >= 0 ? this.values[offset] : 0))
      this.traceSink.onBlock(this.tick, time, block, true, gates)
    }
    return true
  }

  private finalizeTick(time: number): void {
    // z⁻¹ 等块在本 tick 所有组合输出稳定后再采样输入，下一 tick 才输出。
    for (const block of this.executed) {
      if (!block.endTick) {
        continue
      }
      this.readInputs(block)
      this.runBlockEndTick(block, this.createStepArgs(block, time))
    }
    this.delayed.set(this.values)
    this.tick += 1
  }

  private finishPartialDebugTick(): void {
    if (this.debugCursor === null) {
      return
    }
    const time = this.tick / this.tickRate
    for (let index = this.debugCursor; index < this.scheduledOrder.length; index += 1) {
      this.executeScheduledBlock(this.scheduledOrder[index] as RuntimeBlock, time)
    }
    this.finalizeTick(time)
    this.debugCursor = null
    this.debugExecutedIds = []
  }

  private stepOnce(): void {
    this.beginTick()
    const time = this.tick / this.tickRate
    for (const block of this.scheduledOrder) {
      this.executeScheduledBlock(block, time)
    }
    this.finalizeTick(time)
  }
}
