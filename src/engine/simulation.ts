import type { ScopeFrame } from './types'
import type { RuntimeBlock, StepArgs, TriggerGroupRuntime } from './runtime'
import { Scheduler } from './scheduler'

export class SimulationError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'SimulationError'
  }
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
  ) {
    this.blocks = blocks
    this.tickRate = tickRate
    this.paramHandlers = paramHandlers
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
      block.reset()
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
    block.onParamsChanged?.(block.params)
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
        inputs[index] = 0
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
      block.step(this.createStepArgs(block, time))
      for (let index = 0; index < block.outputValues.length; index += 1) {
        const value = block.outputValues[index]
        if (!Number.isFinite(value)) {
          throw new SimulationError(`元件「${block.name}」输出非有限数值（NaN / Inf）`)
        }
        const offset = block.outputOffsets[index]
        if (offset >= 0) {
          this.values[offset] = value
        }
      }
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
      block.step(this.createStepArgs(block, time))

      for (let index = 0; index < block.outputValues.length; index += 1) {
        const value = block.outputValues[index]
        if (!Number.isFinite(value)) {
          throw new SimulationError(`元件「${block.name}」输出非有限数值（NaN / Inf）`)
        }
        const offset = block.outputOffsets[index]
        if (offset >= 0) {
          this.values[offset] = value
        }
      }
      this.executed.push(block)
    }

    // 上游参数可能在上一个 tick 或暂停期间被修改：等常数源本 tick 更新后再折叠。
    if (this.constexprDirty) {
      this.evaluateConstexpr()
    }

    // z⁻¹ 等块在本 tick 所有组合输出稳定后再采样输入，下一 tick 才输出。
    for (const block of this.executed) {
      if (!block.endTick) {
        continue
      }
      this.readInputs(block)
      block.endTick(this.createStepArgs(block, time))
    }

    for (const block of due) {
      this.dueMask[block.topoIndex] = 0
    }
    this.delayed.set(this.values)
    this.tick += 1
    this.scheduler.reschedule(due)
  }
}
