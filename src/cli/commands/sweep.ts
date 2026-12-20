/** 命令层：参数扫描模式（按评估或摘要排序）。 */
import { resolve } from 'node:path'
import { compileProject } from '../../engine/compile'
import { EventConfigError, EventScheduler, type EventBatch } from '../../engine/events'
import { summarizeSignals } from '../../engine/signalSummary'
import { SimulationError } from '../../engine/simulation'
import { evaluateProject } from '../../engine/testbench'
import type { Project } from '../../schema/project'
import type { TestbenchConfig } from '../../schema/testbench'
import { csvNumber, formatFinalValues } from '../io/csv'
import { writeJsonFile } from '../io/files'
import type { CliOptions, SignalRef, SweepCandidate } from '../options/types'
import { applyOverrideValue } from '../options/overrides'
import { resolveSignalsForSimulation } from '../shared/signals'

function compareSweepCandidates(
  left: SweepCandidate,
  right: SweepCandidate,
  rankedByEvaluation: boolean,
): number {
  if (left.ok !== right.ok) {
    return left.ok ? -1 : 1
  }
  if (rankedByEvaluation && left.ok && right.ok) {
    if (left.passed !== right.passed) {
      return left.passed ? -1 : 1
    }
    const scoreDifference = (right.score ?? 0) - (left.score ?? 0)
    if (scoreDifference !== 0) {
      return scoreDifference
    }
    const excessDifference = (left.violationExcess ?? 0) - (right.violationExcess ?? 0)
    if (excessDifference !== 0) {
      return excessDifference
    }
  }
  return left.index - right.index
}

function printSweepSummary(payload: {
  candidates: SweepCandidate[]
  sweep: {
    mode: string
    total: number
    returned?: number
    axes: Array<{ path: string; values: unknown[] }>
  }
}): void {
  console.log(
    `参数扫描完成：${payload.sweep.total} 个候选，模式 ${payload.sweep.mode}；按排名显示前 ${Math.min(
      payload.candidates.length,
      20,
    )} 个`,
  )
  for (const candidate of payload.candidates.slice(0, 20)) {
    const assignments = Object.entries(candidate.assignments)
      .map(([path, value]) => `${path}=${JSON.stringify(value)}`)
      .join(', ')
    if (!candidate.ok) {
      console.log(`#${candidate.rank} ${assignments} → 失败：${candidate.error ?? '未知错误'}`)
      continue
    }
    if (typeof candidate.score === 'number') {
      console.log(
        `#${candidate.rank} ${assignments} → ${candidate.passed ? '通过' : '未通过'}，得分 ${
          candidate.score
        }${candidate.violationExcess ? `，超出量=${csvNumber(candidate.violationExcess)}` : ''}`,
      )
    } else {
      console.log(`#${candidate.rank} ${assignments} → 完成`)
    }
  }
  if (payload.candidates.length > 20) {
    console.log(`… 其余 ${payload.candidates.length - 20} 个候选见 JSON`)
  } else if (payload.sweep.returned !== undefined && payload.sweep.returned < payload.sweep.total) {
    console.log(
      `… 其余 ${payload.sweep.total - payload.sweep.returned} 个候选已按 --sweep-top 裁剪`,
    )
  }
}

export function runSweepMode(
  baseProject: Project,
  options: CliOptions,
  testbench: TestbenchConfig | undefined,
  payloadBase: { project: string; projectName: string },
  eventBatches: EventBatch[],
): number {
  const started = performance.now()
  const clone = structuredClone(baseProject)
  for (const axis of options.sweepAxes) {
    try {
      applyOverrideValue(clone, axis.path, axis.values[0])
    } catch (error) {
      console.error(error instanceof Error ? error.message : String(error))
      return 2
    }
  }

  const targetTicks = testbench
    ? 0
    : (options.ticks ??
      Math.max(1, Math.round((options.seconds ?? 1) * baseProject.global.tickRate)))
  const candidates: SweepCandidate[] = []
  options.sweepAssignments.forEach((assignments, index) => {
    const candidateProject = structuredClone(baseProject)
    candidateProject.global = { ...candidateProject.global, mode: 'max' }
    try {
      for (const [path, value] of Object.entries(assignments)) {
        applyOverrideValue(candidateProject, path, value)
      }
      if (testbench) {
        const evaluation = evaluateProject(candidateProject, testbench, {
          ...(options.ticks !== undefined ? { ticks: options.ticks } : {}),
          ...(options.seconds !== undefined ? { seconds: options.seconds } : {}),
          events: eventBatches,
        })
        candidates.push({
          index,
          rank: 0,
          assignments,
          ok: true,
          passed: evaluation.passed,
          score: evaluation.score,
          violationExcess: evaluation.violationExcess,
          evaluation,
          ...(evaluation.failureKind === 'config' || evaluation.failureKind === 'runtime'
            ? { errorKind: evaluation.failureKind }
            : {}),
        })
      } else {
        const { simulation, issues, origins } = compileProject(candidateProject)
        const errors = issues.filter((issue) => issue.severity === 'error')
        if (!simulation || errors.length > 0) {
          throw new Error(errors.map((issue) => issue.message).join('；') || '编译失败')
        }
        let scheduler: EventScheduler | null = null
        if (eventBatches.length > 0) {
          try {
            scheduler = new EventScheduler({
              project: candidateProject,
              simulation,
              origins,
              batches: eventBatches,
            })
          } catch (error) {
            if (error instanceof EventConfigError) {
              throw new Error(`事件配置错误：${error.message}`, { cause: error })
            }
            throw error
          }
        }
        const signals = resolveSignalsForSimulation(
          simulation.blocks,
          candidateProject,
          options,
          true,
        )
        if (signals.length === 0) {
          throw new Error('没有可导出的信号；请用 --signal 指定，或在工程中放置示波器。')
        }
        const times = new Float64Array(targetTicks)
        const arrays = new Map<SignalRef, Float64Array>()
        for (const signal of signals) {
          arrays.set(signal, new Float64Array(targetTicks))
        }
        for (let tick = 1; tick <= targetTicks; tick += 1) {
          const executingTick = simulation.tick
          scheduler?.beforeTick(executingTick)
          simulation.advance(1)
          const position = tick - 1
          times[position] = simulation.tick / simulation.tickRate
          for (const signal of signals) {
            const target = arrays.get(signal)
            if (target) {
              target[position] = signal.block.outputValues[signal.portIndex] ?? 0
            }
          }
          scheduler?.afterTick(executingTick)
        }
        const measurements = summarizeSignals(
          times,
          Object.fromEntries(signals.map((signal) => [signal.label, arrays.get(signal)!])),
        )
        candidates.push({
          index,
          rank: 0,
          assignments,
          ok: true,
          signals: formatFinalValues(signals),
          summary: measurements,
          ...(scheduler ? { events: scheduler.getSummary() } : {}),
        })
      }
    } catch (error) {
      candidates.push({
        index,
        rank: 0,
        assignments,
        ok: false,
        errorKind: error instanceof SimulationError ? 'runtime' : 'config',
        error: error instanceof Error ? error.message : String(error),
      })
    }
  })

  const rankedByEvaluation = testbench !== undefined
  candidates.sort((left, right) => compareSweepCandidates(left, right, rankedByEvaluation))
  candidates.forEach((candidate, rank) => {
    candidate.rank = rank + 1
  })

  const returnedCandidates =
    options.sweepTop !== undefined ? candidates.slice(0, options.sweepTop) : candidates
  const payload = {
    ...payloadBase,
    name: testbench?.name ?? baseProject.meta.name,
    tickRate: baseProject.global.tickRate,
    sweep: {
      mode: testbench ? 'evaluate' : 'summary',
      axes: options.sweepAxes.map((axis) => ({
        path: axis.path,
        values: axis.values,
        count: axis.values.length,
      })),
      total: candidates.length,
      ...(options.sweepTop !== undefined ? { returned: returnedCandidates.length } : {}),
      ...(testbench ? {} : { ticks: targetTicks }),
      elapsedMs: Math.round(performance.now() - started),
    },
    candidates: returnedCandidates,
  }
  if (options.jsonPath && !writeJsonFile(options.jsonPath, payload)) {
    return 1
  }
  if (options.quiet) {
    if (!options.jsonPath) {
      console.log(JSON.stringify(payload, null, 2))
    }
  } else {
    printSweepSummary(payload)
    if (options.jsonPath) {
      console.log(`JSON：${resolve(options.jsonPath)}`)
    }
  }
  return candidates.some((candidate) => candidate.ok) ? 0 : 1
}
