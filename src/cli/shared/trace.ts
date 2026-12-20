/** 共享层：trace 采集器创建、信号过滤校验、落盘与摘要。 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import type { RuntimeBlock } from '../../engine/runtime'
import { resolveSignalSpec } from '../../engine/signalAliases'
import type { Simulation } from '../../engine/simulation'
import { TraceCollector } from '../../engine/trace'
import type { Project } from '../../schema/project'
import { DEFAULT_TRACE_MAX_SNAPSHOTS, type CliOptions } from '../options/types'
import { CliUsageError } from '../options/usage'

function resolveTraceSnapshotTicks(options: CliOptions, totalTicks: number): number[] {
  const ticks = new Set<number>(options.traceTicks)
  if (
    options.traceFrom !== undefined ||
    options.traceTo !== undefined ||
    options.traceEvery !== undefined
  ) {
    const start = options.traceFrom ?? 0
    const end = options.traceTo ?? Math.max(0, totalTicks - 1)
    const step = options.traceEvery ?? 1
    if (start > end) {
      throw new CliUsageError('--trace-from 不能大于 --trace-to')
    }
    for (let tick = start; tick <= end; tick += step) {
      ticks.add(tick)
    }
  }
  const sorted = [...ticks].sort((a, b) => a - b)
  const maxSnapshots = options.traceMaxSnapshots ?? DEFAULT_TRACE_MAX_SNAPSHOTS
  if (sorted.length > maxSnapshots) {
    throw new CliUsageError(
      `trace 快照数量 ${sorted.length} 超过上限 ${maxSnapshots}；请增大 --trace-every、缩小 --trace-from/--trace-to 范围，或提高 --trace-max-snapshots`,
    )
  }
  return sorted
}

export function createTraceCollector(
  project: Project,
  options: CliOptions,
  totalTicks: number,
): TraceCollector | null {
  if (!options.tracePath) {
    return null
  }
  const tickSnapshots = resolveTraceSnapshotTicks(options, totalTicks)
  const signalFilter = options.traceSignals.map((spec) => resolveSignalSpec(project, spec))
  return new TraceCollector([], {
    tickSnapshots,
    signalFilter,
    maxSnapshots: options.traceMaxSnapshots ?? DEFAULT_TRACE_MAX_SNAPSHOTS,
  })
}

export function validateTraceSignalFilter(
  project: Project,
  options: CliOptions,
  blocks: RuntimeBlock[],
): string | null {
  const filterSignals = options.traceSignals.map((spec) => resolveSignalSpec(project, spec))
  for (let index = 0; index < filterSignals.length; index += 1) {
    const canonical = filterSignals[index]
    const dot = canonical.lastIndexOf('.')
    const blockId = dot > 0 ? canonical.slice(0, dot) : canonical
    const port = dot > 0 ? canonical.slice(dot + 1) : ''
    const block = blocks.find((candidate) => candidate.id === blockId)
    const valid = Boolean(block?.outputPortIds.includes(port))
    if (!valid) {
      return `--trace-signal 找不到运行时信号 ${options.traceSignals[index]}（解析为 ${canonical}）`
    }
  }
  return null
}

export function writeTraceFile(
  options: CliOptions,
  collector: TraceCollector,
  simulation: Simulation,
  project: Project,
  targetTicks: number,
): boolean {
  if (!options.tracePath) {
    return true
  }
  const report = collector.report({
    project: resolve(options.projectPath),
    name: project.meta.name,
    targetTicks,
    simulation,
  })
  try {
    mkdirSync(dirname(resolve(options.tracePath)), { recursive: true })
    writeFileSync(options.tracePath, `${JSON.stringify(report, null, 2)}\n`, 'utf8')
    return true
  } catch (error) {
    console.error(`写入 trace 失败：${error instanceof Error ? error.message : String(error)}`)
    return false
  }
}

export function printTraceSummary(
  options: CliOptions,
  collector: TraceCollector,
  simulation: Simulation,
  project: Project,
  targetTicks: number,
): void {
  if (!options.tracePath || options.quiet) {
    return
  }
  const report = collector.report({
    project: resolve(options.projectPath),
    name: project.meta.name,
    targetTicks,
    simulation,
  })
  const anomalies = report.events.filter((event) => event.kind !== 'runtimeError').length
  console.log(
    `Trace：${resolve(options.tracePath)}（${report.executionOrder.length} 个调度块，${anomalies} 条异常摘要${
      options.traceTicks.length > 0 ? `，快照 tick：${options.traceTicks.join(', ')}` : ''
    }）`,
  )
}
