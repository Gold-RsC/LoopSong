import type { AppliedEventRecord } from './events'
import type { RuntimeBlock } from './runtime'
import type { Simulation, SimulationErrorDetails } from './simulation'

export interface SimulationTraceSink {
  onBlock(
    tick: number,
    time: number,
    block: RuntimeBlock,
    executed: boolean,
    gateValues: number[],
  ): void
}

export interface TraceGateValue {
  signal: string | null
  offset: number
  value: number
}

export interface TraceEventSample {
  tick: number
  time: number
  inputs?: Record<string, number>
  outputs?: Record<string, number>
}

export interface TraceFrozenSample extends TraceEventSample {
  gateValues: TraceGateValue[]
}

export interface TraceSaturationSample extends TraceEventSample {
  input: number
  output: number
}

export interface TraceDivisorSample extends TraceEventSample {
  numerator: number
  denominator: number
  output: number
}

export interface TraceBlockStats {
  id: string
  name: string
  type: string
  executions: number
  frozenCount: number
  firstFrozen?: TraceFrozenSample
  lastExecution?: TraceEventSample
  saturation: {
    count: number
    first?: TraceSaturationSample
    last?: TraceSaturationSample
  }
  nearZeroDivisor: {
    count: number
    first?: TraceDivisorSample
    last?: TraceDivisorSample
  }
}

export interface TraceSnapshotEntry {
  blockId: string
  blockName: string
  blockType: string
  executed: boolean
  frozen: boolean
  reason?: 'trigger-low'
  gateValues: TraceGateValue[]
  inputs: Record<string, number> | null
  outputs: Record<string, number>
}

export interface TraceRuntimeError {
  message: string
  details?: SimulationErrorDetails
}

export interface TraceReport {
  project?: string
  name?: string
  tickRate: number
  ticksCompleted: number
  time: number
  targetTicks?: number
  executionOrder: Array<{
    order: number
    id: string
    name: string
    type: string
    scopeGated: boolean
  }>
  constexprBlocks: Array<{ id: string; name: string; type: string }>
  blocks: Record<string, TraceBlockStats>
  events: Array<Record<string, unknown>>
  tickSnapshots: Record<string, TraceSnapshotEntry[]>
  signalFilter: string[] | null
  snapshotPolicy: {
    requested: number
    requestedTicks: number[]
    maxSnapshots: number
    captured: number
    truncated: boolean
  }
  runtimeError?: TraceRuntimeError
}

export interface TraceCollectorOptions {
  /** 需要记录逐块完整快照的 tick（可多个；未运行到的 tick 输出空数组）。 */
  tickSnapshots?: Iterable<number>
  /** 只保留这些运行时信号的端口值（blockId.port）；空表示全部。 */
  signalFilter?: Iterable<string>
  /** 允许的最大快照数量（仅用于报告元数据）。 */
  maxSnapshots?: number
}

/**
 * 命令行 --trace 的运行时诊断收集器。
 * 只记录摘要与首次异常样本，避免把每个 tick 的完整数据写进文件；
 * 如需查看某个 tick 内逐块执行过程，用 --trace-tick 指定 tick。
 */
export class TraceCollector implements SimulationTraceSink {
  private readonly ownerByOffset = new Map<number, { signal: string }>()
  private readonly stats = new Map<string, TraceBlockStats>()
  private readonly tickSnapshots = new Map<number, TraceSnapshotEntry[]>()
  private runtimeError: TraceRuntimeError | null = null
  private readonly parameterChanges: AppliedEventRecord[] = []
  private readonly signalFilter: Set<string> | null
  private readonly maxSnapshots: number

  constructor(blocks: RuntimeBlock[] = [], options: TraceCollectorOptions = {}) {
    this.attachBlocks(blocks)
    const filter = options.signalFilter ? [...options.signalFilter] : []
    this.signalFilter = filter.length > 0 ? new Set(filter) : null
    this.maxSnapshots = options.maxSnapshots ?? 200
    for (const tick of options.tickSnapshots ?? []) {
      this.tickSnapshots.set(tick, [])
    }
  }

  private readInputs(block: RuntimeBlock): Record<string, number> {
    const values: Record<string, number> = {}
    for (let index = 0; index < block.inputPortIds.length; index += 1) {
      const portId = block.inputPortIds[index]
      if (this.signalFilter) {
        const source = block.inputSources[index] ?? -1
        const ownerSignal = source >= 0 ? this.ownerByOffset.get(source)?.signal : undefined
        if (!ownerSignal || !this.signalFilter.has(ownerSignal)) {
          continue
        }
      }
      values[portId] = block.inputValues[index] ?? 0
    }
    return values
  }

  private readOutputs(block: RuntimeBlock): Record<string, number> {
    const values: Record<string, number> = {}
    for (let index = 0; index < block.outputPortIds.length; index += 1) {
      const portId = block.outputPortIds[index]
      if (this.signalFilter && !this.signalFilter.has(`${block.id}.${portId}`)) {
        continue
      }
      values[portId] = block.outputValues[index] ?? 0
    }
    return values
  }

  /** 编译完成后绑定运行时块，用于把触发门控信号偏移映射回“blockId.port”。 */
  attachBlocks(blocks: RuntimeBlock[]): void {
    this.ownerByOffset.clear()
    for (const block of blocks) {
      for (let index = 0; index < block.outputOffsets.length; index += 1) {
        const offset = block.outputOffsets[index]
        if (offset >= 0) {
          const port = block.outputPortIds[index] ?? `#${index}`
          this.ownerByOffset.set(offset, { signal: `${block.id}.${port}` })
        }
      }
    }
  }

  private mapGates(offsets: number[], values: number[]): TraceGateValue[] {
    return offsets.map((offset, index) => {
      const owner = this.ownerByOffset.get(offset)
      return {
        signal: owner?.signal ?? null,
        offset,
        value: values[index] ?? 0,
      }
    })
  }

  private ensureStats(block: RuntimeBlock): TraceBlockStats {
    let stats = this.stats.get(block.id)
    if (!stats) {
      stats = {
        id: block.id,
        name: block.name,
        type: block.type,
        executions: 0,
        frozenCount: 0,
        saturation: { count: 0 },
        nearZeroDivisor: { count: 0 },
      }
      this.stats.set(block.id, stats)
    }
    return stats
  }

  onBlock(
    tick: number,
    time: number,
    block: RuntimeBlock,
    executed: boolean,
    gateValues: number[],
  ): void {
    const stats = this.ensureStats(block)
    const snapshot = this.tickSnapshots.get(tick)
    if (!executed) {
      stats.frozenCount += 1
      const gates = this.mapGates(block.scopeGates, gateValues)
      if (!stats.firstFrozen) {
        stats.firstFrozen = {
          tick,
          time,
          gateValues: gates,
          outputs: this.readOutputs(block),
        }
      }
      if (snapshot) {
        snapshot.push({
          blockId: block.id,
          blockName: block.name,
          blockType: block.type,
          executed: false,
          frozen: true,
          reason: 'trigger-low',
          gateValues: gates,
          inputs: null,
          outputs: this.readOutputs(block),
        })
      }
      return
    }

    stats.executions += 1
    const inputs = this.readInputs(block)
    const outputs = this.readOutputs(block)
    const sample: TraceEventSample = { tick, time, inputs, outputs }
    stats.lastExecution = sample
    if (snapshot) {
      snapshot.push({
        blockId: block.id,
        blockName: block.name,
        blockType: block.type,
        executed: true,
        frozen: false,
        gateValues: this.mapGates(block.scopeGates, gateValues),
        inputs,
        outputs,
      })
    }

    if (block.type === 'saturation') {
      const input = block.inputValues[0] ?? 0
      const output = block.outputValues[0] ?? 0
      if (input !== output) {
        stats.saturation.count += 1
        const event: TraceSaturationSample = { tick, time, input, output }
        if (!stats.saturation.first) {
          stats.saturation.first = event
        }
        stats.saturation.last = event
      }
    } else if (block.type === 'divide') {
      const denominator = block.inputValues[1] ?? 0
      if (Math.abs(denominator) <= 1e-12) {
        stats.nearZeroDivisor.count += 1
        const event: TraceDivisorSample = {
          tick,
          time,
          numerator: block.inputValues[0] ?? 0,
          denominator,
          output: block.outputValues[0] ?? 0,
        }
        if (!stats.nearZeroDivisor.first) {
          stats.nearZeroDivisor.first = event
        }
        stats.nearZeroDivisor.last = event
      }
    }
  }

  recordRuntimeError(message: string, details?: SimulationErrorDetails): void {
    this.runtimeError = details ? { message, details } : { message }
  }

  /** 记录事件调度器应用的参数修改（trace 中以 parameterChange 事件输出）。 */
  recordParameterChange(record: AppliedEventRecord): void {
    if (this.parameterChanges.length < 1000) {
      this.parameterChanges.push(record)
    }
  }

  report(options: {
    project?: string
    name?: string
    targetTicks?: number
    simulation: Simulation
  }): TraceReport {
    const { simulation } = options
    const scheduled = simulation.getScheduledOrder()
    const constexpr = simulation.getConstexprOrder()
    const orderIndex = new Map(scheduled.map((block, index) => [block.id, index]))
    const blocks: Record<string, TraceBlockStats> = {}
    for (const block of scheduled) {
      const stats = this.ensureStats(block)
      blocks[block.id] = {
        ...stats,
        ...(stats.saturation.count === 0
          ? { saturation: { count: 0 } }
          : { saturation: stats.saturation }),
        ...(stats.nearZeroDivisor.count === 0
          ? { nearZeroDivisor: { count: 0 } }
          : { nearZeroDivisor: stats.nearZeroDivisor }),
      }
    }

    const events: Array<Record<string, unknown>> = []
    for (const block of scheduled) {
      const stats = blocks[block.id]
      if (!stats) {
        continue
      }
      if (stats.firstFrozen) {
        events.push({
          kind: 'frozen',
          blockId: block.id,
          blockName: block.name,
          blockType: block.type,
          ...stats.firstFrozen,
        })
      }
      if (stats.saturation.first) {
        events.push({
          kind: 'saturation',
          blockId: block.id,
          blockName: block.name,
          blockType: block.type,
          ...stats.saturation.first,
        })
      }
      if (stats.nearZeroDivisor.first) {
        events.push({
          kind: 'nearZeroDivisor',
          blockId: block.id,
          blockName: block.name,
          blockType: block.type,
          ...stats.nearZeroDivisor.first,
        })
      }
    }
    for (const record of this.parameterChanges) {
      for (const action of record.actions) {
        events.push({
          kind: 'parameterChange',
          tick: record.effectiveTick,
          time: record.effectiveTick / simulation.tickRate,
          eventId: record.id,
          source: record.source,
          triggerKind: record.triggerKind,
          triggerTick: record.triggerTick,
          effectiveTick: record.effectiveTick,
          path: action.path,
          value: action.value,
          ...(record.triggeredBy ? { triggeredBy: record.triggeredBy } : {}),
          ...(record.condition ? { condition: record.condition } : {}),
        })
      }
    }
    events.sort((left, right) => {
      const leftTick = Number(left.tick ?? 0)
      const rightTick = Number(right.tick ?? 0)
      if (leftTick !== rightTick) {
        return leftTick - rightTick
      }
      return (
        (orderIndex.get(String(left.blockId)) ?? 0) - (orderIndex.get(String(right.blockId)) ?? 0)
      )
    })
    if (this.runtimeError) {
      events.push({
        kind: 'runtimeError',
        message: this.runtimeError.message,
        ...(this.runtimeError.details ?? {}),
      })
    }

    const tickSnapshots: Record<string, TraceSnapshotEntry[]> = {}
    const sortedSnapshotTicks = [...this.tickSnapshots.keys()].sort((a, b) => a - b)
    for (const tick of sortedSnapshotTicks) {
      tickSnapshots[String(tick)] = this.tickSnapshots.get(tick) ?? []
    }
    const captured = sortedSnapshotTicks.filter(
      (tick) => (this.tickSnapshots.get(tick)?.length ?? 0) > 0,
    ).length

    return {
      ...(options.project ? { project: options.project } : {}),
      ...(options.name ? { name: options.name } : {}),
      tickRate: simulation.tickRate,
      ticksCompleted: simulation.tick,
      time: simulation.tick / simulation.tickRate,
      ...(options.targetTicks !== undefined ? { targetTicks: options.targetTicks } : {}),
      signalFilter: this.signalFilter ? [...this.signalFilter].sort() : null,
      snapshotPolicy: {
        requested: sortedSnapshotTicks.length,
        requestedTicks: sortedSnapshotTicks,
        maxSnapshots: this.maxSnapshots,
        captured,
        truncated: false,
      },
      executionOrder: scheduled.map((block, index) => ({
        order: index + 1,
        id: block.id,
        name: block.name,
        type: block.type,
        scopeGated: block.scopeGates.length > 0,
      })),
      constexprBlocks: constexpr.map((block) => ({
        id: block.id,
        name: block.name,
        type: block.type,
      })),
      blocks,
      events,
      tickSnapshots,
      ...(this.runtimeError ? { runtimeError: this.runtimeError } : {}),
    }
  }
}
