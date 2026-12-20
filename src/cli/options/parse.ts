import { createInlineEvent } from '../../engine/events'
import { parseOverrideValue } from './overrides'
import { expandSweepAssignments, parseSweepSpec } from './sweep'
import { CliUsageError } from './usage'
import type { CliOptions } from './types'

function parseIntArg(value: string | undefined, name: string): number {
  if (value === undefined || !/^\d+$/.test(value)) {
    throw new CliUsageError(`${name} 需要正整数`)
  }
  const parsed = Number(value)
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    throw new CliUsageError(`${name} 需要正整数`)
  }
  return parsed
}

function parseNonNegativeIntArg(value: string | undefined, name: string): number {
  if (value === undefined || !/^\d+$/.test(value)) {
    throw new CliUsageError(`${name} 需要非负整数`)
  }
  const parsed = Number(value)
  if (!Number.isSafeInteger(parsed) || parsed < 0) {
    throw new CliUsageError(`${name} 需要非负整数`)
  }
  return parsed
}

function parseSeconds(value: string | undefined): number {
  if (value === undefined) {
    throw new CliUsageError('--seconds 需要数值')
  }
  const parsed = Number(value)
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new CliUsageError('--seconds 需要大于 0 的有限数值')
  }
  return parsed
}

function parseInlineTimedEvent(
  raw: string,
  mode: 'tick' | 'seconds',
): { at: { tick: number } | { seconds: number }; path: string; value: unknown } {
  const colon = raw.indexOf(':')
  if (colon <= 0) {
    throw new CliUsageError(`--at-${mode} 格式应为 <${mode}>:<path>=<value>：${raw}`)
  }
  const whenRaw = raw.slice(0, colon).trim()
  const rest = raw.slice(colon + 1)
  const equals = rest.indexOf('=')
  if (equals <= 0) {
    throw new CliUsageError(`--at-${mode} 格式应为 <${mode}>:<path>=<value>：${raw}`)
  }
  const path = rest.slice(0, equals).trim()
  const value = parseOverrideValue(rest.slice(equals + 1))
  if (mode === 'tick') {
    if (!/^\d+$/.test(whenRaw)) {
      throw new CliUsageError(`--at-tick 的 tick 必须是非负整数：${raw}`)
    }
    const tick = Number(whenRaw)
    if (!Number.isSafeInteger(tick) || tick < 0) {
      throw new CliUsageError(`--at-tick 的 tick 必须是非负整数：${raw}`)
    }
    return { at: { tick }, path, value }
  }
  const seconds = Number(whenRaw)
  if (!Number.isFinite(seconds) || seconds < 0) {
    throw new CliUsageError(`--at-seconds 的秒数必须是非负有限数值：${raw}`)
  }
  return { at: { seconds }, path, value }
}

export function parseArgs(argv: string[]): CliOptions | 'help' {
  const options: CliOptions = {
    projectPath: '',
    signals: [],
    sampleEvery: 1,
    listSignals: false,
    auditLayout: false,
    quiet: false,
    overrides: [],
    summary: false,
    traceTicks: [],
    evaluate: false,
    sweepAxes: [],
    sweepAssignments: [],
    inlineEvents: [],
    validate: false,
    listFunctions: false,
    traceSignals: [],
  }
  const sweepSpecs: string[] = []
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    const next = (): string => {
      const value = argv[index + 1]
      if (value === undefined) {
        throw new CliUsageError(`${arg} 缺少参数`)
      }
      index += 1
      return value
    }
    switch (arg) {
      case '--help':
      case '-h':
        return 'help'
      case '--project':
      case '-p':
        options.projectPath = next()
        break
      case '--ticks':
      case '-n':
        options.ticks = parseIntArg(next(), '--ticks')
        break
      case '--seconds':
      case '-s':
        options.seconds = parseSeconds(next())
        break
      case '--csv':
        options.csvPath = next()
        break
      case '--json':
        options.jsonPath = next()
        break
      case '--signal':
        options.signals.push(next())
        break
      case '--scope':
        options.scopeId = next()
        break
      case '--sample-every':
        options.sampleEvery = parseIntArg(next(), '--sample-every')
        break
      case '--set':
        options.overrides.push(next())
        break
      case '--summary':
      case '--measure':
        options.summary = true
        break
      case '--trace':
        options.tracePath = next()
        break
      case '--trace-tick':
        options.traceTicks.push(parseNonNegativeIntArg(next(), '--trace-tick'))
        break
      case '--trace-from':
        options.traceFrom = parseNonNegativeIntArg(next(), '--trace-from')
        break
      case '--trace-to':
        options.traceTo = parseNonNegativeIntArg(next(), '--trace-to')
        break
      case '--trace-every':
        options.traceEvery = parseIntArg(next(), '--trace-every')
        break
      case '--trace-signal':
        options.traceSignals.push(next())
        break
      case '--trace-max-snapshots':
        options.traceMaxSnapshots = parseIntArg(next(), '--trace-max-snapshots')
        break
      case '--validate':
        options.validate = true
        break
      case '--list-functions':
        options.listFunctions = true
        break
      case '--describe-block':
        options.describeBlock = next()
        break
      case '--evaluate':
        options.evaluate = true
        break
      case '--testbench':
        options.testbenchPath = next()
        break
      case '--sweep':
        sweepSpecs.push(next())
        break
      case '--events':
        options.eventsPath = next()
        break
      case '--at-tick': {
        const parsed = parseInlineTimedEvent(next(), 'tick')
        options.inlineEvents.push(
          createInlineEvent(options.inlineEvents.length + 1, parsed.at, parsed.path, parsed.value),
        )
        break
      }
      case '--at-seconds': {
        const parsed = parseInlineTimedEvent(next(), 'seconds')
        options.inlineEvents.push(
          createInlineEvent(options.inlineEvents.length + 1, parsed.at, parsed.path, parsed.value),
        )
        break
      }
      case '--list-signals':
        options.listSignals = true
        break
      case '--audit-layout':
        options.auditLayout = true
        break
      case '--quiet':
        options.quiet = true
        break
      default:
        throw new CliUsageError(`未知参数：${arg}`)
    }
  }
  const catalogQuery = Boolean(options.describeBlock || options.listFunctions)
  if (!options.projectPath && !catalogQuery) {
    throw new CliUsageError('必须提供 --project <工程.json>')
  }
  if (options.ticks !== undefined && options.seconds !== undefined) {
    throw new CliUsageError('--ticks 与 --seconds 只能二选一')
  }
  if (options.scopeId && options.signals.length > 0) {
    throw new CliUsageError('--scope 与 --signal 不能同时使用')
  }
  if (options.traceTicks.length > 0 && !options.tracePath) {
    throw new CliUsageError('--trace-tick 只能与 --trace 一起使用')
  }
  if (
    !options.tracePath &&
    (options.traceFrom !== undefined ||
      options.traceTo !== undefined ||
      options.traceEvery !== undefined ||
      options.traceSignals.length > 0 ||
      options.traceMaxSnapshots !== undefined)
  ) {
    throw new CliUsageError(
      '--trace-from / --trace-to / --trace-every / --trace-signal / --trace-max-snapshots 只能与 --trace 一起使用',
    )
  }
  if (
    options.traceFrom !== undefined &&
    options.traceTo !== undefined &&
    options.traceFrom > options.traceTo
  ) {
    throw new CliUsageError('--trace-from 不能大于 --trace-to')
  }
  if (sweepSpecs.length > 0) {
    options.sweepAxes = sweepSpecs.map(parseSweepSpec)
    options.sweepAssignments = expandSweepAssignments(options.sweepAxes)
  }
  const hasSweep = options.sweepAxes.length > 0
  if (hasSweep && options.evaluate) {
    throw new CliUsageError(
      '--sweep 与 --evaluate 不能同时使用；有 testbench 时 --sweep 会自动按评估排序',
    )
  }
  if (options.evaluate && (options.signals.length > 0 || options.scopeId)) {
    throw new CliUsageError(
      '--evaluate 的观测信号由 testbench 指标指定，不能同时使用 --signal / --scope',
    )
  }
  if ((options.evaluate || hasSweep) && options.csvPath) {
    throw new CliUsageError('--csv 不能与 --evaluate / --sweep 同时使用')
  }
  if ((options.evaluate || hasSweep) && options.tracePath) {
    throw new CliUsageError('--trace 不能与 --evaluate / --sweep 同时使用')
  }
  if (options.testbenchPath && !options.evaluate && !hasSweep) {
    throw new CliUsageError('--testbench 需要配合 --evaluate 或 --sweep 使用')
  }
  if (
    (options.eventsPath || options.inlineEvents.length > 0) &&
    (options.listSignals || options.auditLayout || options.validate)
  ) {
    throw new CliUsageError(
      '--events / --at-tick / --at-seconds 不能与 --list-signals / --audit-layout / --validate 同时使用',
    )
  }
  return options
}
