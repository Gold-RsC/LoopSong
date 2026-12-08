import type { ScopeFrame } from './types'
import type { RuntimeBlock, StepArgs } from './runtime'
import { Scheduler } from './scheduler'

export class SimulationError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'SimulationError'
  }
}

export class Simulation {
  readonly blocks: RuntimeBlock[]
  readonly tickRate: number
  tick = 0
  private prev: Float64Array
  private next: Float64Array
  private scheduler: Scheduler

  constructor(blocks: RuntimeBlock[], tickRate: number) {
    this.blocks = blocks
    this.tickRate = tickRate
    const signalCount = blocks.reduce((sum, block) => sum + block.outputValues.length, 0)
    this.prev = new Float64Array(signalCount)
    this.next = new Float64Array(signalCount)
    this.scheduler = new Scheduler(blocks)
    this.reset()
  }

  reset(): void {
    this.tick = 0
    this.prev.fill(0)
    this.next.fill(0)
    for (const block of this.blocks) {
      block.reset()
      for (let index = 0; index < block.outputValues.length; index += 1) {
        const offset = block.outputOffsets[index]
        if (offset >= 0) {
          const value = block.initialOutputs[index]
          this.prev[offset] = value
          this.next[offset] = value
        }
      }
    }
    this.scheduler.reset(this.blocks)
  }

  advance(count = 1): void {
    for (let index = 0; index < count; index += 1) {
      this.stepOnce()
    }
  }

  updateParams(blockId: string, patch: Record<string, unknown>): void {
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

  private stepOnce(): void {
    const due = this.scheduler.popDue(this.tick)
    this.next.set(this.prev)
    const time = this.tick / this.tickRate

    for (const block of due) {
      const inputs = block.inputValues
      for (let index = 0; index < inputs.length; index += 1) {
        const source = block.inputSources[index]
        inputs[index] = source >= 0 ? this.prev[source] : 0
      }

      const args: StepArgs = {
        tick: this.tick,
        time,
        dt: block.continuous ? 1 / this.tickRate : block.trigger.period / this.tickRate,
        tickRate: this.tickRate,
        inputs,
        connected: block.inputConnected,
      }

      block.step(args)

      for (let index = 0; index < block.outputValues.length; index += 1) {
        const value = block.outputValues[index]
        if (!Number.isFinite(value)) {
          throw new SimulationError(`元件「${block.name}」输出非有限数值（NaN / Inf）`)
        }
        const offset = block.outputOffsets[index]
        if (offset >= 0) {
          this.next[offset] = value
        }
      }
    }

    const swap = this.prev
    this.prev = this.next
    this.next = swap
    this.tick += 1
    this.scheduler.reschedule(due)
  }
}
