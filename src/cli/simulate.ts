import { closeSync, mkdirSync, openSync, readFileSync, writeFileSync, writeSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { getBlockDefinition } from '../blocks/catalog'
import { hydrateBuiltinProject } from '../components/hydrate'
import { compileProject } from '../engine/compile'
import { expandProject } from '../engine/expand'
import {
  createInlineEvent,
  EventConfigError,
  EventScheduler,
  type EventBatch,
  type EventExecutionSummary,
} from '../engine/events'
import type { RuntimeBlock } from '../engine/runtime'
import { summarizeSignals, type SignalSummary } from '../engine/signalSummary'
import { resolveSignalSpec } from '../engine/signalAliases'
import { Simulation, SimulationError } from '../engine/simulation'
import { evaluateProject, TestbenchError, type EvaluationResult } from '../engine/testbench'
import { TraceCollector } from '../engine/trace'
import { builtinFunctionModules } from '../functions/builtinModules'
import { auditProjectLayout, formatLayoutIssue } from '../layout/audit'
import { eventScheduleSchema, type SimulationEvent } from '../schema/events'
import {
  decodeProject,
  ProjectFormatError,
  type FunctionModuleDefinition,
  type Project,
} from '../schema/project'
import { testbenchSchema, type TestbenchConfig } from '../schema/testbench'
import type { ValidationIssue } from '../schema/validate'
import { applyOverrides, applyOverrideValue, parseOverrideValue } from './overrides'
import { expandSweepAssignments, parseSweepSpec, type SweepAxis } from './sweep'
import { CliUsageError } from './usage'

export { CliUsageError } from './usage'

const HELP = `LoopSong 命令行仿真

用法：
  npm run sim -- --project <工程.json> [选项]
  npm run sim -- --list-functions [--json <文件>] [--quiet]
  npm run sim -- --describe-block <blockType> [--json <文件>] [--quiet]

运行时长（二选一，默认 1 秒）：
  --ticks, -n <整数>       运行指定 tick 数
  --seconds, -s <秒>       运行指定秒数（按工程 tickRate 换算）

输出：
  --csv <文件>            导出 CSV：tick,time,信号...
  --json <文件>           导出结果 JSON
  --signal <blockId.port|别名> 选择要导出的信号，可重复；默认取示波器通道源
  --scope <scopeId>       指定使用哪个示波器的通道作为默认信号
  --sample-every <整数>   CSV 采样间隔 tick，默认 1
  --summary, --measure    输出测量摘要（min/max/mean/rms/acRms/峰值因数/频率/THD/谐波/RMS包络）
  --trace <文件>          导出运行诊断：执行顺序、冻结/饱和/近零除/参数修改事件与逐块采样
  --trace-tick <tick>     记录指定 tick 的逐块快照，可重复
  --trace-from <tick>     快照区间起点（含），默认 0
  --trace-to <tick>       快照区间终点（含），默认最后一个 tick
  --trace-every <n>       区间内每 n 个 tick 记录一个快照，默认 1
  --trace-signal <ref>    只保留指定信号（运行时 id 或别名）的端口值，可重复
  --trace-max-snapshots <n> 快照数量上限，默认 200；超过时报用法错误
  --list-signals          列出运行时信号后退出；配合 --json 或 --quiet 输出 JSON
  --audit-layout          检查节点重叠、间距与接口方向后退出
  --validate              校验工程格式 / 语义 / 编译（可加 --audit-layout）并输出 JSON

查询命令（不需要运行仿真）：
  --validate [--json <文件>]       校验并输出 { ok, formatErrors, issues, compile, layout? }
  --list-signals [--json <文件>]   列出 {signal, alias, kind, unit, ...}（--quiet 输出 JSON）
  --list-functions [--json <文件>] 列出内置 + 工程自定义函数对象（无 -p 时只列内置）
  --describe-block <type> [--json <文件>] 输出基础元件定义（端口、参数、字段等）

事件调度（CLI 与 testbench 共用 schema）：
  --events <文件>         事件文件 { "events": [...] }，支持 at / when / after
  --at-tick <tick>:<path>=<值>   在指定 tick 执行前修改参数，可重复
  --at-seconds <秒>:<path>=<值>  按秒换算 tick（round(秒*tickRate)），可重复
  --events / --at-* 对普通运行、--evaluate、--sweep 均生效（--evaluate 会与场景事件合并）

设计目标 / 测试台评估：
  --evaluate              按工程 testbench（或 --testbench 文件）运行工况并逐项评估指标
  --testbench <文件>      外部 testbench JSON（结构同工程内的 testbench 字段）
  --sweep <path=值列表|起..止:步长|JSON数组>
                          参数扫描；可重复。有 testbench 时自动按评估结果排序，
                          否则输出所选信号的测量摘要

参数覆盖：
  --set <path=值>         覆盖参数，可重复；值按 JSON 解析。支持：
                            blockId.param                     顶层块 / 组件实例参数
                            blockId.inputValues.port          未连接输入的设定值
                            instance:<instanceId>.<param>     已有函数实例 initArgs
                            function:<moduleId>#<id>.<param>  函数实例 initArgs（不存在则创建）
                            component:<compId>.<blockId>.<p>  组件定义内部块参数
  --project, -p <文件>     工程 JSON 路径（除 --list-functions / --describe-block 外必需）
  --quiet                  只输出错误与最终文件信息；查询/摘要等无 --json 时输出 JSON
  --help, -h               显示本帮助

示例：
  npm run sim -- -p proj.json -s 2 --signal gain.y --summary --json result.json
  npm run sim -- -p proj.json -n 40000 --at-tick 4000:load.current=5 --events events.json --json result.json
  npm run sim -- -p proj.json -n 40000 --trace trace.json --trace-from 0 --trace-to 100 --trace-every 10 --trace-signal Uo
  npm run sim -- -p proj.json --evaluate --json eval.json
  npm run sim -- -p proj.json --testbench goals.json --evaluate --quiet
  npm run sim -- -p proj.json --sweep pi.kp=1..5:0.5 --sweep pi.ki=20,40,80 --json sweep.json
  npm run sim -- -p proj.json --validate --audit-layout --json validate.json --quiet
  npm run sim -- -p proj.json --list-signals --json signals.json --quiet
  npm run sim -- -p proj.json --list-functions --json functions.json --quiet
  npm run sim -- --describe-block gain --json gain.json --quiet

说明：
  - 仿真在命令行中按 "max" 模式尽可能快地推进；--evaluate 参考输出恒为 max 模式。
  - 信号名使用运行时块 id；组件内部块形如 inst::gain.y，可用 --list-signals 查看；也支持 signals 别名。
  - --evaluate 返回码：0 全部通过；1 指标未达标（failureKind=metric）；2 配置/校验/编译错误（config）；3 运行错误（runtime）。
  - --sweep 返回码 0 表示扫描完成且至少一个候选成功；候选失败记录 error / errorKind 字段。
  - 事件动作通过增量更新应用，不重置 tick；可用 --evaluate / --sweep 与场景事件组合。
  - --summary / --quiet 或 --json 可直接输出 JSON，便于脚本 / AI 读取。
`
interface CliOptions {
  projectPath: string
  ticks?: number
  seconds?: number
  csvPath?: string
  jsonPath?: string
  signals: string[]
  scopeId?: string
  sampleEvery: number
  listSignals: boolean
  auditLayout: boolean
  quiet: boolean
  overrides: string[]
  summary: boolean
  tracePath?: string
  traceTicks: number[]
  evaluate: boolean
  testbenchPath?: string
  sweepAxes: SweepAxis[]
  sweepAssignments: Array<Record<string, unknown>>
  inlineEvents: SimulationEvent[]
  eventsPath?: string
  validate: boolean
  listFunctions: boolean
  describeBlock?: string
  traceFrom?: number
  traceTo?: number
  traceEvery?: number
  traceSignals: string[]
  traceMaxSnapshots?: number
}

const DEFAULT_TRACE_MAX_SNAPSHOTS = 200

interface SignalRef {
  key: string
  label: string
  block: RuntimeBlock
  portIndex: number
}

interface SweepCandidate {
  index: number
  rank: number
  assignments: Record<string, unknown>
  ok: boolean
  passed?: boolean
  score?: number
  violationExcess?: number
  evaluation?: EvaluationResult
  signals?: Record<string, number>
  summary?: Record<string, SignalSummary>
  events?: EventExecutionSummary
  error?: string
  errorKind?: 'config' | 'runtime'
}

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

function parseArgs(argv: string[]): CliOptions | 'help' {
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

function printIssues(issues: ValidationIssue[], quiet: boolean): void {
  for (const issue of issues) {
    if (quiet && issue.severity === 'warning') {
      continue
    }
    const level = issue.severity === 'error' ? '错误' : '警告'
    console.error(`[${level}] ${issue.message}`)
  }
}

function offsetOwnerMap(
  simulationBlocks: RuntimeBlock[],
): Map<number, { block: RuntimeBlock; portIndex: number }> {
  const result = new Map<number, { block: RuntimeBlock; portIndex: number }>()
  for (const block of simulationBlocks) {
    for (let index = 0; index < block.outputOffsets.length; index += 1) {
      const offset = block.outputOffsets[index]
      if (offset >= 0) {
        result.set(offset, { block, portIndex: index })
      }
    }
  }
  return result
}

function makeSignal(
  block: RuntimeBlock,
  portIndex: number,
  dedupe: Map<string, SignalRef>,
): SignalRef {
  const port = block.outputPortIds[portIndex] ?? `#${portIndex}`
  const key = `${block.id}.${port}`
  const existing = dedupe.get(key)
  if (existing) {
    return existing
  }
  const signal: SignalRef = {
    key,
    label: key,
    block,
    portIndex,
  }
  dedupe.set(key, signal)
  return signal
}

function resolveExplicitSignals(
  simulationBlocks: RuntimeBlock[],
  specs: string[],
  project?: Project,
): SignalRef[] {
  const dedupe = new Map<string, SignalRef>()
  const result: SignalRef[] = []
  for (const rawSpec of specs) {
    const spec = project ? resolveSignalSpec(project, rawSpec) : rawSpec
    const dot = spec.lastIndexOf('.')
    if (dot <= 0 || dot === spec.length - 1) {
      throw new CliUsageError(`--signal 格式应为 blockId.port 或信号别名：${rawSpec}`)
    }
    const blockId = spec.slice(0, dot)
    const port = spec.slice(dot + 1)
    const block = simulationBlocks.find((candidate) => candidate.id === blockId)
    if (!block) {
      throw new CliUsageError(`--signal 找不到运行时块 ${blockId}（${rawSpec}）`)
    }
    const portIndex = block.outputPortIds.indexOf(port)
    if (portIndex < 0) {
      throw new CliUsageError(
        `运行时块 ${blockId} 没有输出端口 ${port}（可用：${block.outputPortIds.join(', ') || '无'}）`,
      )
    }
    const signal = makeSignal(block, portIndex, dedupe)
    if (!result.includes(signal)) {
      result.push(signal)
    }
  }
  return result
}

function resolveScopeSignals(
  simulationBlocks: RuntimeBlock[],
  scopeId: string | undefined,
): SignalRef[] {
  const scopes = simulationBlocks.filter((block) => block.type === 'scope')
  if (scopes.length === 0) {
    if (scopeId) {
      throw new CliUsageError('工程中没有示波器')
    }
    return []
  }
  const owners = offsetOwnerMap(simulationBlocks)
  const selected = scopeId ? scopes.filter((scope) => scope.id === scopeId) : scopes
  if (selected.length === 0) {
    throw new CliUsageError(
      `找不到示波器 ${scopeId}（可用：${scopes.map((scope) => scope.id).join(', ')}）`,
    )
  }
  const dedupe = new Map<string, SignalRef>()
  const result: SignalRef[] = []
  for (const scope of selected) {
    for (const source of scope.inputSources) {
      if (source < 0) {
        continue
      }
      const owner = owners.get(source)
      if (!owner) {
        continue
      }
      const signal = makeSignal(owner.block, owner.portIndex, dedupe)
      if (!result.includes(signal)) {
        result.push(signal)
      }
    }
  }
  return result
}

function resolveDefaultSignals(simulationBlocks: RuntimeBlock[]): SignalRef[] {
  const dedupe = new Map<string, SignalRef>()
  const result: SignalRef[] = []
  const skippedTypes = new Set([
    'scope',
    'constant',
    'clock',
    'componentInput',
    'componentOutput',
    'componentParam',
  ])
  for (const block of simulationBlocks) {
    if (block.id.includes('::') || skippedTypes.has(block.type)) {
      continue
    }
    for (let index = 0; index < block.outputPortIds.length; index += 1) {
      const signal = makeSignal(block, index, dedupe)
      result.push(signal)
    }
  }
  return result
}

function resolveSignalsForSimulation(
  simulationBlocks: RuntimeBlock[],
  project: Project,
  options: CliOptions,
  quiet: boolean,
): SignalRef[] {
  if (options.signals.length > 0) {
    return resolveExplicitSignals(simulationBlocks, options.signals, project)
  }
  let signals = resolveScopeSignals(simulationBlocks, options.scopeId)
  if (signals.length === 0 && !options.scopeId) {
    signals = resolveDefaultSignals(simulationBlocks)
    if (!quiet && signals.length > 0) {
      console.error('未找到示波器通道，默认导出顶层基础块输出；可用 --signal 指定。')
    }
  }
  return signals
}

function listSignals(simulationBlocks: RuntimeBlock[]): void {
  for (const block of simulationBlocks) {
    if (block.outputPortIds.length === 0) {
      continue
    }
    for (let index = 0; index < block.outputPortIds.length; index += 1) {
      const port = block.outputPortIds[index] ?? `#${index}`
      console.log(`${block.id}.${port}\t${block.type}\t${block.name}`)
    }
  }
}

function csvEscape(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value
}

function csvNumber(value: number): string {
  if (Number.isNaN(value)) {
    return 'NaN'
  }
  if (value === Number.POSITIVE_INFINITY) {
    return 'Infinity'
  }
  if (value === Number.NEGATIVE_INFINITY) {
    return '-Infinity'
  }
  if (value === 0) {
    return '0'
  }
  return value.toPrecision(9)
}

function formatOptionalNumber(value: number | null): string {
  return value === null ? '—' : csvNumber(value)
}

function formatSummaryLine(label: string, summary: SignalSummary): string {
  const frequency = summary.frequencyHz === null ? '—' : `${csvNumber(summary.frequencyHz)}Hz`
  const thd = summary.thdPercent === null ? '—' : `${csvNumber(summary.thdPercent)}%`
  return `${label}：min=${formatOptionalNumber(summary.min)} max=${formatOptionalNumber(
    summary.max,
  )} mean=${formatOptionalNumber(summary.mean)} rms=${formatOptionalNumber(
    summary.rms,
  )} AC有效值=${formatOptionalNumber(summary.acRms)} 峰峰值=${formatOptionalNumber(
    summary.peakToPeak,
  )} 峰值=${formatOptionalNumber(summary.absoluteMax)} 波峰因数=${formatOptionalNumber(
    summary.crestFactor,
  )} 频率=${frequency} THD=${thd} 首值=${formatOptionalNumber(
    summary.first,
  )} 末值=${formatOptionalNumber(summary.last)}`
}

class CsvWriter {
  private fd: number
  private rows = 0
  private buffer: string[] = []
  private bufferLength = 0

  constructor(
    path: string,
    private readonly signals: SignalRef[],
  ) {
    mkdirSync(dirname(resolve(path)), { recursive: true })
    this.fd = openSync(path, 'w')
    this.writeLine(['tick', 'time', ...signals.map((signal) => signal.label)])
  }

  writeSample(tick: number, time: number): void {
    const values = [String(tick), time.toFixed(7)]
    for (const signal of this.signals) {
      values.push(csvNumber(signal.block.outputValues[signal.portIndex]))
    }
    this.writeLine(values)
    this.rows += 1
  }

  close(): number {
    this.flush()
    closeSync(this.fd)
    return this.rows
  }

  private writeLine(values: string[]): void {
    const line = `${values.map(csvEscape).join(',')}\n`
    this.buffer.push(line)
    this.bufferLength += line.length
    if (this.buffer.length >= 512 || this.bufferLength >= 65536) {
      this.flush()
    }
  }

  private flush(): void {
    if (this.buffer.length === 0) {
      return
    }
    writeSync(this.fd, this.buffer.join(''))
    this.buffer = []
    this.bufferLength = 0
  }
}

function formatFinalValues(signals: SignalRef[]): Record<string, number> {
  const values: Record<string, number> = {}
  for (const signal of signals) {
    values[signal.label] = signal.block.outputValues[signal.portIndex]
  }
  return values
}

function writeJsonFile(path: string, payload: unknown): boolean {
  try {
    mkdirSync(dirname(resolve(path)), { recursive: true })
    writeFileSync(path, `${JSON.stringify(payload, null, 2)}\n`, 'utf8')
    return true
  } catch (error) {
    console.error(`写入 JSON 失败：${error instanceof Error ? error.message : String(error)}`)
    return false
  }
}

function loadTestbenchFile(path: string): TestbenchConfig {
  let text: string
  try {
    text = readFileSync(resolve(path), 'utf8')
  } catch (error) {
    throw new Error(
      `读取 testbench 文件失败：${error instanceof Error ? error.message : String(error)}`,
      { cause: error },
    )
  }
  let raw: unknown
  try {
    raw = JSON.parse(text) as unknown
  } catch (error) {
    throw new Error(
      `testbench 文件不是合法的 JSON：${error instanceof Error ? error.message : String(error)}`,
      { cause: error },
    )
  }
  const parsed = testbenchSchema.safeParse(raw)
  if (!parsed.success) {
    const messages = parsed.error.issues.map((issue) => {
      const prefix = issue.path.length > 0 ? `${issue.path.join('.')}: ` : ''
      return `${prefix}${issue.message}`
    })
    throw new Error(`testbench 文件格式错误：${messages.join('；')}`)
  }
  return parsed.data
}

function loadEventScheduleFile(path: string): SimulationEvent[] {
  let text: string
  try {
    text = readFileSync(resolve(path), 'utf8')
  } catch (error) {
    throw new Error(`读取事件文件失败：${error instanceof Error ? error.message : String(error)}`, {
      cause: error,
    })
  }
  const stripped = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text
  let raw: unknown
  try {
    raw = JSON.parse(stripped) as unknown
  } catch (error) {
    throw new Error(
      `事件文件不是合法的 JSON：${error instanceof Error ? error.message : String(error)}`,
      { cause: error },
    )
  }
  const parsed = eventScheduleSchema.safeParse(raw)
  if (!parsed.success) {
    const messages = parsed.error.issues.map((issue) => {
      const prefix = issue.path.length > 0 ? `${issue.path.join('.')}: ` : ''
      return `${prefix}${issue.message}`
    })
    throw new Error(`事件文件格式错误：${messages.join('；')}`)
  }
  return parsed.data.events
}

function buildEventBatches(
  inlineEvents: SimulationEvent[],
  fileEvents: SimulationEvent[],
): EventBatch[] {
  const batches: EventBatch[] = []
  if (inlineEvents.length > 0) {
    batches.push({ source: 'cli-inline', events: inlineEvents })
  }
  if (fileEvents.length > 0) {
    batches.push({ source: 'cli-file', events: fileEvents })
  }
  return batches
}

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

function emitQueryResult(
  payload: unknown,
  options: CliOptions,
  human?: (payload: unknown) => void,
): boolean {
  if (options.jsonPath) {
    if (!writeJsonFile(options.jsonPath, payload)) {
      return false
    }
    if (!options.quiet) {
      console.log(`JSON：${resolve(options.jsonPath)}`)
    }
    return true
  }
  if (options.quiet || !human) {
    console.log(JSON.stringify(payload, null, 2))
    return true
  }
  human(payload)
  return true
}

interface FunctionCatalogEntry {
  id: string
  name: string
  source: 'builtin' | 'project'
  description: string
  params: FunctionModuleDefinition['params']
  methods: FunctionModuleDefinition['methods']
  getter: FunctionModuleDefinition['getter'] | null
}

function summarizeFunctionModule(
  module: FunctionModuleDefinition,
  source: 'builtin' | 'project',
): FunctionCatalogEntry {
  return {
    id: module.id,
    name: module.name,
    source,
    description: module.description,
    params: module.params,
    methods: module.methods,
    getter: module.getter ?? null,
  }
}

function buildFunctionCatalog(project?: Project): FunctionCatalogEntry[] {
  const entries = new Map<string, FunctionCatalogEntry>()
  for (const module of builtinFunctionModules) {
    entries.set(module.id, summarizeFunctionModule(module, 'builtin'))
  }
  for (const module of project?.functionModules ?? []) {
    if (module.id.startsWith('builtin.') && entries.has(module.id)) {
      continue
    }
    entries.set(module.id, summarizeFunctionModule(module, 'project'))
  }
  return [...entries.values()]
}

function printFunctionListHuman(payload: unknown): void {
  const data = payload as { functions: FunctionCatalogEntry[] }
  for (const entry of data.functions) {
    const methods = entry.methods.map((method) => method.name).join(',') || '—'
    console.log(`${entry.id}\t${entry.source}\t${entry.name}\t方法: ${methods}`)
  }
}

function buildSignalListPayload(project: Project, blocks: RuntimeBlock[]) {
  let outputDefs = new Map<
    string,
    Array<{ id: string; label?: string; kind?: string; unit?: string }>
  >()
  try {
    const expanded = expandProject(project)
    outputDefs = new Map(
      expanded.blocks.map((block) => [
        block.id,
        block.definition.outputs.map((port) => ({
          id: port.id,
          label: port.label,
          kind: port.kind,
          unit: port.unit,
        })),
      ]),
    )
  } catch {
    // 编译已通过时正常不会失败；降级为无端口元数据。
  }
  const aliasesByTarget = new Map<string, string[]>()
  for (const [alias, target] of Object.entries(project.signals ?? {})) {
    const list = aliasesByTarget.get(target) ?? []
    list.push(alias)
    aliasesByTarget.set(target, list)
  }
  const result: Array<Record<string, unknown>> = []
  for (const block of blocks) {
    const defs = outputDefs.get(block.id)
    for (let index = 0; index < block.outputPortIds.length; index += 1) {
      const port = block.outputPortIds[index] ?? `#${index}`
      const signal = `${block.id}.${port}`
      const def = defs?.[index]
      const aliases = aliasesByTarget.get(signal) ?? []
      result.push({
        signal,
        alias: aliases[0] ?? null,
        aliases,
        blockId: block.id,
        blockName: block.name,
        blockType: block.type,
        port,
        portLabel: def?.label ?? null,
        kind: def?.kind ?? 'number',
        unit: def?.unit ?? null,
      })
    }
  }
  return result
}

function printEvaluation(result: EvaluationResult): void {
  console.log(
    `评估${result.passed ? '通过' : '未通过'}：得分 ${result.score} / 100${
      result.violationExcess > 0 ? `，超出量=${csvNumber(result.violationExcess)}` : ''
    }${result.failureKind !== 'none' ? `（failureKind=${result.failureKind}）` : ''}`,
  )
  if (
    result.failureMessage &&
    (result.failureKind === 'config' || result.failureKind === 'runtime')
  ) {
    console.log(`失败原因：${result.failureMessage}`)
  }
  for (const scenario of result.scenarios) {
    const title = scenario.name ? `${scenario.id}（${scenario.name}）` : scenario.id
    if (scenario.error) {
      console.log(`工况 ${title}：运行失败 — ${scenario.error}`)
      continue
    }
    console.log(`工况 ${title}：${scenario.passed ? '通过' : '未通过'}，得分 ${scenario.score}`)
    for (const metric of scenario.metrics) {
      const value =
        metric.value === null
          ? '—'
          : `${csvNumber(metric.value)}${metric.unit ? ` ${metric.unit}` : ''}`
      const bounds: string[] = []
      if (metric.min !== undefined) bounds.push(`≥ ${csvNumber(metric.min)}`)
      if (metric.max !== undefined) bounds.push(`≤ ${csvNumber(metric.max)}`)
      const expectation = bounds.length > 0 ? `（${bounds.join('，')}）` : ''
      const note = metric.note ? `，${metric.note}` : ''
      console.log(`  ${metric.passed ? '✓' : '✗'} ${metric.id} = ${value}${expectation}${note}`)
    }
  }
  if (result.crossMetrics.length > 0) {
    console.log('跨工况指标：')
    for (const metric of result.crossMetrics) {
      const value =
        metric.value === null
          ? '—'
          : `${csvNumber(metric.value)}${metric.unit ? ` ${metric.unit}` : ''}`
      const bounds: string[] = []
      if (metric.min !== undefined) bounds.push(`≥ ${csvNumber(metric.min)}`)
      if (metric.max !== undefined) bounds.push(`≤ ${csvNumber(metric.max)}`)
      const expectation = bounds.length > 0 ? `（${bounds.join('，')}）` : ''
      const note = metric.note ? `，${metric.note}` : ''
      console.log(
        `  ${metric.passed ? '✓' : '✗'} ${metric.id} = ${value}${expectation}${note}（${metric.scenarioA} vs ${metric.scenarioB}）`,
      )
    }
  }
}

function emitEvaluationConfigError(
  payloadBase: { project: string; projectName: string },
  info: { name?: string; tickRate?: number },
  message: string,
  options: CliOptions,
): number {
  const payload = {
    ...payloadBase,
    name: info.name ?? payloadBase.projectName ?? '',
    tickRate: info.tickRate ?? 0,
    passed: false,
    failureKind: 'config',
    failureMessage: message,
    score: 0,
    violationExcess: 0,
    scenarios: [],
    violations: [],
    errors: [{ kind: 'config', message }],
  }
  if (options.jsonPath) {
    writeJsonFile(options.jsonPath, payload)
  }
  if (options.quiet) {
    if (!options.jsonPath) {
      console.log(JSON.stringify(payload, null, 2))
    }
  } else if (options.jsonPath) {
    console.error(`JSON：${resolve(options.jsonPath)}`)
  }
  console.error(message)
  return 2
}

function writeTraceFile(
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

function printTraceSummary(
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
  sweep: { mode: string; total: number; axes: Array<{ path: string; values: unknown[] }> }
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
  }
}

function runSweepMode(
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
      ...(testbench ? {} : { ticks: targetTicks }),
      elapsedMs: Math.round(performance.now() - started),
    },
    candidates,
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

function runEvaluateMode(
  project: Project,
  options: CliOptions,
  testbench: TestbenchConfig,
  payloadBase: { project: string; projectName: string },
  eventBatches: EventBatch[],
): number {
  let result: EvaluationResult
  try {
    result = evaluateProject(project, testbench, {
      ...(options.ticks !== undefined ? { ticks: options.ticks } : {}),
      ...(options.seconds !== undefined ? { seconds: options.seconds } : {}),
      events: eventBatches,
    })
  } catch (error) {
    const message =
      error instanceof TestbenchError || error instanceof Error ? error.message : String(error)
    return emitEvaluationConfigError(
      payloadBase,
      { name: testbench.name ?? project.meta.name, tickRate: project.global.tickRate },
      `评估失败：${message}`,
      options,
    )
  }
  const payload = {
    ...payloadBase,
    name: result.name ?? project.meta.name,
    tickRate: project.global.tickRate,
    passed: result.passed,
    failureKind: result.failureKind,
    ...(result.failureMessage ? { failureMessage: result.failureMessage } : {}),
    score: result.score,
    violationExcess: result.violationExcess,
    scenarios: result.scenarios,
    crossMetrics: result.crossMetrics,
    violations: result.violations,
    errors: result.errors,
  }
  if (options.jsonPath && !writeJsonFile(options.jsonPath, payload)) {
    return 1
  }
  if (options.quiet) {
    if (!options.jsonPath) {
      console.log(JSON.stringify(payload, null, 2))
    }
  } else {
    printEvaluation(result)
    if (options.jsonPath) {
      console.log(`JSON：${resolve(options.jsonPath)}`)
    }
  }
  if (result.failureKind === 'config') {
    return 2
  }
  if (result.failureKind === 'runtime') {
    return 3
  }
  return result.passed ? 0 : 1
}

function runValidateMode(options: CliOptions): number {
  let project: Project | null = null
  let formatErrors: string[] = []
  try {
    const text = readFileSync(resolve(options.projectPath), 'utf8')
    project = hydrateBuiltinProject(decodeProject(text))
    applyOverrides(project, options.overrides)
  } catch (error) {
    if (error instanceof ProjectFormatError) {
      formatErrors = error.issues
    } else {
      formatErrors = [error instanceof Error ? error.message : String(error)]
    }
  }
  if (!project) {
    const payload = {
      project: resolve(options.projectPath),
      name: null,
      ok: false,
      formatErrors,
      issues: [],
      compile: { ok: false, simulation: false, issues: [] },
      ...(options.auditLayout ? { layout: { ok: false, issues: [] } } : {}),
    }
    if (!emitQueryResult(payload, options)) {
      return 1
    }
    return 1
  }

  const { simulation, issues } = compileProject(project)
  const errorIssues = issues.filter((issue) => issue.severity === 'error')
  const compileOk = simulation !== null && errorIssues.length === 0
  let layout: { ok: boolean; issues: unknown[] } | undefined
  let layoutOk = true
  if (options.auditLayout) {
    const layoutIssues = auditProjectLayout(project)
    layoutOk = layoutIssues.length === 0
    layout = { ok: layoutOk, issues: layoutIssues }
  }
  const ok = formatErrors.length === 0 && compileOk && layoutOk
  const payload = {
    project: resolve(options.projectPath),
    name: project.meta.name,
    ok,
    formatErrors,
    issues,
    compile: {
      ok: compileOk,
      simulation: simulation !== null,
      issues,
    },
    ...(layout ? { layout } : {}),
    presentation: project.presentation?.mode ?? 'compact',
    groups: project.groups?.length ?? 0,
    signals: Object.keys(project.signals ?? {}).length,
    testbench: project.testbench ? true : false,
  }
  if (!emitQueryResult(payload, options)) {
    return 1
  }
  return ok ? 0 : 1
}

export async function runSimulationCli(argv: string[]): Promise<number> {
  let options: CliOptions
  try {
    const parsed = parseArgs(argv)
    if (parsed === 'help') {
      console.log(HELP)
      return 0
    }
    options = parsed
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    console.error('使用 --help 查看用法。')
    return 2
  }

  if (options.describeBlock !== undefined) {
    const definition = getBlockDefinition(options.describeBlock)
    if (!definition) {
      console.error(`未知元件类型：${options.describeBlock}`)
      return 1
    }
    if (!emitQueryResult({ block: definition }, options)) {
      return 1
    }
    return 0
  }
  if (options.listFunctions && !options.projectPath) {
    const payload = { functions: buildFunctionCatalog() }
    if (!emitQueryResult(payload, options, printFunctionListHuman)) {
      return 1
    }
    return 0
  }
  if (options.validate) {
    return runValidateMode(options)
  }

  let project: Project
  try {
    const text = readFileSync(resolve(options.projectPath), 'utf8')
    project = hydrateBuiltinProject(decodeProject(text))
    applyOverrides(project, options.overrides)
    project.global = { ...project.global, mode: 'max' }
  } catch (error) {
    let message: string
    let usage = false
    if (error instanceof ProjectFormatError) {
      message = `工程格式错误：${error.issues.join('；')}`
    } else if (error instanceof CliUsageError) {
      message = error.message
      usage = true
    } else {
      message = `读取工程失败：${error instanceof Error ? error.message : String(error)}`
    }
    if (options.evaluate) {
      const code = emitEvaluationConfigError(
        { project: resolve(options.projectPath), projectName: '' },
        { name: '' },
        message,
        options,
      )
      if (usage && !options.quiet) {
        console.error('使用 --help 查看用法。')
      }
      return code
    }
    console.error(message)
    if (usage) {
      console.error('使用 --help 查看用法。')
      return 2
    }
    return 1
  }

  if (options.listFunctions) {
    const payload = { functions: buildFunctionCatalog(project) }
    if (!emitQueryResult(payload, options, printFunctionListHuman)) {
      return 1
    }
    return 0
  }

  let externalTestbench: TestbenchConfig | undefined
  if (options.testbenchPath) {
    try {
      externalTestbench = loadTestbenchFile(options.testbenchPath)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      if (options.evaluate) {
        return emitEvaluationConfigError(
          { project: resolve(options.projectPath), projectName: project.meta.name },
          { name: project.meta.name, tickRate: project.global.tickRate },
          message,
          options,
        )
      }
      console.error(message)
      return 2
    }
  }
  const testbench = externalTestbench ?? project.testbench

  let fileEvents: SimulationEvent[] = []
  if (options.eventsPath) {
    try {
      fileEvents = loadEventScheduleFile(options.eventsPath)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      if (options.evaluate) {
        return emitEvaluationConfigError(
          { project: resolve(options.projectPath), projectName: project.meta.name },
          { name: project.meta.name, tickRate: project.global.tickRate },
          message,
          options,
        )
      }
      console.error(message)
      return 2
    }
  }
  const eventBatches = buildEventBatches(options.inlineEvents, fileEvents)

  if (options.auditLayout) {
    const layoutIssues = auditProjectLayout(project)
    if (layoutIssues.length === 0) {
      if (!options.quiet) {
        console.log('布局检查通过：没有重叠、间距过小或接口方向问题。')
      }
      return 0
    }
    for (const issue of layoutIssues) {
      console.log(formatLayoutIssue(issue))
    }
    console.error(`布局检查失败：${layoutIssues.length} 个问题`)
    return 1
  }

  const payloadBase = {
    project: resolve(options.projectPath),
    projectName: project.meta.name,
  }

  if (options.evaluate) {
    if (!testbench) {
      return emitEvaluationConfigError(
        payloadBase,
        { name: project.meta.name, tickRate: project.global.tickRate },
        '工程未定义 testbench；请使用 --testbench <文件> 或在工程 JSON 中添加 testbench 字段。',
        options,
      )
    }
    return runEvaluateMode(project, options, testbench, payloadBase, eventBatches)
  }

  if (options.sweepAxes.length > 0) {
    return runSweepMode(project, options, testbench, payloadBase, eventBatches)
  }

  const totalTicks =
    options.ticks ?? Math.max(1, Math.round((options.seconds ?? 1) * project.global.tickRate))
  let traceSnapshotTicks: number[] = []
  let traceFilterSignals: string[] = []
  if (options.tracePath) {
    try {
      traceSnapshotTicks = resolveTraceSnapshotTicks(options, totalTicks)
    } catch (error) {
      console.error(error instanceof Error ? error.message : String(error))
      return 2
    }
    traceFilterSignals = options.traceSignals.map((spec) => resolveSignalSpec(project, spec))
  }
  const collector = options.tracePath
    ? new TraceCollector([], {
        tickSnapshots: traceSnapshotTicks,
        signalFilter: traceFilterSignals,
        maxSnapshots: options.traceMaxSnapshots ?? DEFAULT_TRACE_MAX_SNAPSHOTS,
      })
    : null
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
  if (traceFilterSignals.length > 0) {
    for (let index = 0; index < traceFilterSignals.length; index += 1) {
      const canonical = traceFilterSignals[index]
      const dot = canonical.lastIndexOf('.')
      const blockId = dot > 0 ? canonical.slice(0, dot) : canonical
      const port = dot > 0 ? canonical.slice(dot + 1) : ''
      const block = simulation.blocks.find((candidate) => candidate.id === blockId)
      const valid = Boolean(block?.outputPortIds.includes(port))
      if (!valid) {
        console.error(
          `--trace-signal 找不到运行时信号 ${options.traceSignals[index]}（解析为 ${canonical}）`,
        )
        return 2
      }
    }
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
    if (options.jsonPath || options.quiet) {
      const payload = buildSignalListPayload(project, simulation.blocks)
      if (!emitQueryResult(payload, options)) {
        return 1
      }
      return 0
    }
    listSignals(simulation.blocks)
    return 0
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
