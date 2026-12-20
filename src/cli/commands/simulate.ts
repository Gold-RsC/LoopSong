/** 命令层：普通仿真运行、信号导出、摘要与 trace 落盘。 */
import { resolve } from 'node:path'
import { compileProject } from '../../engine/compile'
import { EventConfigError, EventScheduler, type EventBatch } from '../../engine/events'
import { summarizeSignals } from '../../engine/signalSummary'
import { SimulationError } from '../../engine/simulation'
import type { TraceCollector } from '../../engine/trace'
import type { Project } from '../../schema/project'
import type { ValidationIssue } from '../../schema/validate'
import { CsvWriter, csvNumber, formatFinalValues, formatSummaryLine } from '../io/csv'
import { writeJsonFile } from '../io/files'
import type { CliOptions, SignalRef } from '../options/types'
import { resolveSignalsForSimulation } from '../shared/signals'
import {
  createTraceCollector,
  printTraceSummary,
  validateTraceSignalFilter,
  writeTraceFile,
} from '../shared/trace'
import { runListSignals } from './query'

function printIssues(issues: ValidationIssue[], quiet: boolean): void {
  for (const issue of issues) {
    if (quiet && issue.severity === 'warning') {
      continue
    }
    const level = issue.severity === 'error' ? '错误' : '警告'
    console.error(`[${level}] ${issue.message}`)
  }
}

export function runSimulateMode(
  project: Project,
  options: CliOptions,
  eventBatches: EventBatch[],
  payloadBase: { project: string; projectName: string },
): number {
  const totalTicks =
    options.ticks ?? Math.max(1, Math.round((options.seconds ?? 1) * project.global.tickRate))
  let collector: TraceCollector | null = null
  try {
    collector = createTraceCollector(project, options, totalTicks)
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    return 2
  }
  const { simulation, issues, origins } = compileProject(
    project,
    collector ? { traceSink: collector } : undefined,
  )
  printIssues(issues, options.quiet)
  const errors = issues.filter((issue) => issue.severity === 'error')
  if (!simulation || errors.length > 0) {
    console.error(`编译失败：${errors.length} 个错误`)
    return 1
  }
  const traceSignalError = validateTraceSignalFilter(project, options, simulation.blocks)
  if (traceSignalError) {
    console.error(traceSignalError)
    return 2
  }
  collector?.attachBlocks(simulation.blocks)

  let scheduler: EventScheduler | null = null
  if (eventBatches.length > 0) {
    try {
      scheduler = new EventScheduler({
        project,
        simulation,
        origins,
        batches: eventBatches,
        ...(collector ? { onApplied: (record) => collector.recordParameterChange(record) } : {}),
      })
    } catch (error) {
      if (error instanceof EventConfigError) {
        console.error(`事件配置错误：${error.message}`)
        return 2
      }
      throw error
    }
  }

  if (options.listSignals) {
    return runListSignals(project, simulation.blocks, options)
  }

  let signals: SignalRef[]
  try {
    signals = resolveSignalsForSimulation(simulation.blocks, project, options, options.quiet)
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    return 1
  }
  if (signals.length === 0) {
    console.error('没有可导出的信号；请用 --signal 指定，或在工程中放置示波器。')
    return 1
  }

  const targetTicks = totalTicks
  const started = performance.now()
  let csvWriter: CsvWriter | null = null
  if (options.csvPath) {
    try {
      csvWriter = new CsvWriter(options.csvPath, signals)
    } catch (error) {
      console.error(`创建 CSV 失败：${error instanceof Error ? error.message : String(error)}`)
      return 1
    }
  }

  const summaryTimes = options.summary ? new Float64Array(targetTicks) : null
  const summaryValues = options.summary
    ? new Map<SignalRef, Float64Array>(
        signals.map((signal) => [signal, new Float64Array(targetTicks)]),
      )
    : null

  let completed = 0
  let runtimeError: SimulationError | null = null
  try {
    if ((summaryTimes && summaryValues) || scheduler) {
      let nextCsvTick = options.sampleEvery
      while (completed < targetTicks) {
        const executingTick = simulation.tick
        scheduler?.beforeTick(executingTick)
        simulation.advance(1)
        completed += 1
        if (summaryTimes && summaryValues) {
          const position = completed - 1
          summaryTimes[position] = simulation.tick / simulation.tickRate
          for (const signal of signals) {
            const target = summaryValues.get(signal)
            if (target) {
              target[position] = signal.block.outputValues[signal.portIndex] ?? 0
            }
          }
        }
        if (csvWriter && (completed >= nextCsvTick || completed === targetTicks)) {
          csvWriter.writeSample(simulation.tick, simulation.tick / simulation.tickRate)
          while (nextCsvTick <= completed) {
            nextCsvTick += options.sampleEvery
          }
        }
        scheduler?.afterTick(executingTick)
      }
    } else {
      while (completed < targetTicks) {
        const step = Math.min(options.sampleEvery, targetTicks - completed)
        simulation.advance(step)
        completed += step
        csvWriter?.writeSample(simulation.tick, simulation.tick / simulation.tickRate)
      }
    }
  } catch (error) {
    if (error instanceof SimulationError) {
      runtimeError = error
    } else {
      try {
        csvWriter?.close()
      } catch {
        // 忽略关闭失败，优先报告运行错误。
      }
      console.error(`运行错误：${error instanceof Error ? error.message : String(error)}`)
      return 1
    }
  }

  let csvRows = 0
  if (csvWriter) {
    try {
      csvRows = csvWriter.close()
    } catch (error) {
      console.error(`写入 CSV 失败：${error instanceof Error ? error.message : String(error)}`)
      return 1
    }
  }

  if (runtimeError) {
    if (collector) {
      collector.recordRuntimeError(runtimeError.message, runtimeError.details)
      writeTraceFile(options, collector, simulation, project, targetTicks)
    }
    console.error(`运行错误：${runtimeError.message}`)
    return 1
  }

  const measurements =
    summaryTimes && summaryValues
      ? summarizeSignals(
          summaryTimes,
          Object.fromEntries(signals.map((signal) => [signal.label, summaryValues.get(signal)!])),
        )
      : null

  const finalValues = formatFinalValues(signals)
  const eventSummary = scheduler?.getSummary() ?? null
  const payload = {
    ...payloadBase,
    name: project.meta.name,
    tick: simulation.tick,
    time: simulation.tick / simulation.tickRate,
    tickRate: simulation.tickRate,
    signals: finalValues,
    ...(measurements ? { measurements } : {}),
    ...(eventSummary ? { events: eventSummary } : {}),
  }
  if (options.jsonPath && !writeJsonFile(options.jsonPath, payload)) {
    return 1
  }
  if (collector) {
    const written = writeTraceFile(options, collector, simulation, project, targetTicks)
    if (!written) {
      return 1
    }
    printTraceSummary(options, collector, simulation, project, targetTicks)
  }

  if (options.quiet) {
    if (options.summary && !options.jsonPath) {
      console.log(JSON.stringify(payload, null, 2))
    }
    return 0
  }

  const elapsed = performance.now() - started
  console.log(
    `仿真完成：${simulation.tick} ticks，${(simulation.tick / simulation.tickRate).toFixed(6)} s，耗时 ${elapsed.toFixed(0)} ms`,
  )
  console.log(`信号：${signals.map((signal) => signal.label).join(', ')}`)
  const entries = Object.entries(finalValues)
  const shown = entries.length > 20 ? entries.slice(0, 20) : entries
  for (const [label, value] of shown) {
    console.log(`${label} = ${csvNumber(value)}`)
  }
  if (entries.length > shown.length) {
    console.log(`… 其余 ${entries.length - shown.length} 个信号见 CSV / JSON`)
  }
  if (measurements) {
    for (const [label, summary] of Object.entries(measurements)) {
      console.log(formatSummaryLine(label, summary))
    }
  }
  if (eventSummary) {
    console.log(
      `已应用事件：${eventSummary.applied} / ${eventSummary.total} 条（触发 ${eventSummary.occurrences} 次）`,
    )
  }
  if (options.csvPath) {
    console.log(`CSV：${resolve(options.csvPath)}（${csvRows} 行）`)
  }
  if (options.jsonPath) {
    console.log(`JSON：${resolve(options.jsonPath)}`)
  }
  return 0
}
