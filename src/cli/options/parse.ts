/** 参数层：argv 解析、子命令前缀处理与选项互斥检查。 */
import { createInlineEvent } from '../../engine/events'
import { resolveCommand, type ResolvedCommand } from './commands'
import { detectHelpRequest } from './help'
import { expandSweepAssignments, parseSweepSpec } from './sweep'
import { CliUsageError } from './usage'
import type { CliOptions } from './types'
import {
  parseInlineTimedEvent,
  parseIntArg,
  parseNonNegativeIntArg,
  parseNonNegativeNumberArg,
  parseSeconds,
} from './values'

export type ParseArgsResult = CliOptions | { help: string }

function applyCommand(command: ResolvedCommand | null, options: CliOptions): void {
  switch (command?.topic) {
    case 'sim summary':
      options.summary = true
      break
    case 'sim trace':
      if (!options.tracePath) {
        throw new CliUsageError('sim trace 需要 --trace <文件>')
      }
      break
    case 'eval evaluate':
      options.evaluate = true
      break
    case 'check validate':
      options.validate = true
      break
    case 'check pins':
      options.checkPins = true
      break
    case 'check order':
      options.checkOrder = true
      break
    case 'check layout':
      options.auditLayout = true
      break
    case 'check autolayout':
      options.autoLayout = true
      break
    case 'query signals':
      options.listSignals = true
      break
    case 'query functions':
      options.listFunctions = true
      break
    default:
      break
  }
}

export function parseArgs(argv: string[]): ParseArgsResult {
  const helpRequest = detectHelpRequest(argv)
  if (helpRequest) {
    return helpRequest
  }
  const command = resolveCommand(argv)
  const args = command?.rest ?? argv
  const options: CliOptions = {
    projectPath: '',
    signals: [],
    sampleEvery: 1,
    listSignals: false,
    auditLayout: false,
    autoLayout: false,
    autolayoutWrite: false,
    quiet: false,
    overrides: [],
    summary: false,
    traceTicks: [],
    evaluate: false,
    sweepAxes: [],
    sweepAssignments: [],
    inlineEvents: [],
    validate: false,
    checkPins: false,
    checkOrder: false,
    strict: false,
    listFunctions: false,
    traceSignals: [],
    failOnRegression: false,
    ...(command?.argument && command.action === 'block' ? { describeBlock: command.argument } : {}),
    ...(command?.argument && command.action === 'function'
      ? { describeFunction: command.argument }
      : {}),
  }
  const sweepSpecs: string[] = []
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index]
    const next = (): string => {
      const value = args[index + 1]
      if (value === undefined) {
        throw new CliUsageError(`${arg} 缺少参数`)
      }
      index += 1
      return value
    }
    switch (arg) {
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
      case '--strict':
        options.strict = true
        break
      case '--policy':
      case '--order-policy': {
        const value = next()
        if (value !== 'auto' && value !== 'loose' && value !== 'strict') {
          throw new CliUsageError('--policy 只能是 auto / loose / strict')
        }
        options.orderPolicyOverride = value === 'auto' ? undefined : value
        break
      }
      case '--sweep-top':
        options.sweepTop = parseIntArg(next(), '--sweep-top')
        break
      case '--baseline':
        options.baselinePath = next()
        break
      case '--baseline-tolerance':
        options.baselineTolerance = parseNonNegativeNumberArg(next(), '--baseline-tolerance')
        break
      case '--fail-on-regression':
        options.failOnRegression = true
        break
      case '--report':
        options.reportPath = next()
        break
      case '--out':
        options.autolayoutOut = next()
        break
      case '--write':
        options.autolayoutWrite = true
        break
      default:
        throw new CliUsageError(`未知参数：${arg}`)
    }
  }

  applyCommand(command, options)
  if (command?.topic === 'eval sweep' && sweepSpecs.length === 0) {
    throw new CliUsageError('eval sweep 需要至少一个 --sweep <path=值列表|起..止:步长|JSON数组>')
  }
  if (
    (options.baselinePath !== undefined ||
      options.baselineTolerance !== undefined ||
      options.failOnRegression) &&
    !options.evaluate
  ) {
    throw new CliUsageError(
      '--baseline / --baseline-tolerance / --fail-on-regression 只能与 eval evaluate 一起使用',
    )
  }
  if (options.failOnRegression && !options.baselinePath) {
    throw new CliUsageError('--fail-on-regression 需要配合 --baseline <文件> 使用')
  }
  if (options.baselineTolerance !== undefined && !options.baselinePath) {
    throw new CliUsageError('--baseline-tolerance 需要配合 --baseline <文件> 使用')
  }
  if (options.reportPath !== undefined && !options.evaluate) {
    throw new CliUsageError('--report 只能与 eval evaluate 一起使用')
  }
  if (options.reportPath !== undefined && !options.reportPath.toLowerCase().endsWith('.md')) {
    throw new CliUsageError('--report 目前只支持 .md 文件')
  }
  if ((options.autolayoutOut !== undefined || options.autolayoutWrite) && !options.autoLayout) {
    throw new CliUsageError('--out / --write 只能与 check autolayout 一起使用')
  }
  if (options.autolayoutOut !== undefined && options.autolayoutWrite) {
    throw new CliUsageError('--out 与 --write 只能二选一')
  }
  if (options.strict && !options.checkPins && !options.checkOrder) {
    throw new CliUsageError('--strict 只能与 check pins 或 check order 一起使用')
  }
  if (options.orderPolicyOverride !== undefined && !options.checkOrder) {
    throw new CliUsageError('--policy / --order-policy 只能与 check order 一起使用')
  }
  if (options.checkOrder && options.strict) {
    if (options.orderPolicyOverride === 'loose') {
      throw new CliUsageError('--strict 与 --policy loose 不能同时使用')
    }
    options.orderPolicyOverride = 'strict'
  }
  const catalogQuery = Boolean(
    options.describeBlock || options.describeFunction || options.listFunctions,
  )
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
  if (options.sweepTop !== undefined && !hasSweep) {
    throw new CliUsageError('--sweep-top 只能与 eval sweep 一起使用')
  }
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
    (options.listSignals ||
      options.auditLayout ||
      options.autoLayout ||
      options.validate ||
      options.checkPins ||
      options.checkOrder)
  ) {
    throw new CliUsageError(
      '--events / --at-tick / --at-seconds 不能与 --list-signals / --audit-layout / --validate / check pins / check order 同时使用',
    )
  }
  return options
}
