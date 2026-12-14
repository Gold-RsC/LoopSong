import { closeSync, mkdirSync, openSync, readFileSync, writeFileSync, writeSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { hydrateBuiltinProject } from '../components/hydrate'
import { compileProject } from '../engine/compile'
import { auditProjectLayout, formatLayoutIssue } from '../layout/audit'
import type { RuntimeBlock } from '../engine/runtime'
import { SimulationError } from '../engine/simulation'
import { decodeProject, ProjectFormatError, type Project } from '../schema/project'
import type { ValidationIssue } from '../schema/validate'

const HELP = `LoopSong 命令行仿真

用法：
  npm run sim -- --project <工程.json> [选项]

运行时长（二选一，默认 1 秒）：
  --ticks, -n <整数>       运行指定 tick 数
  --seconds, -s <秒>       运行指定秒数（按工程 tickRate 换算）

输出：
  --csv <文件>            导出 CSV：tick,time,信号...
  --json <文件>           导出最终信号值 JSON
  --signal <blockId.port> 选择要导出的信号，可重复；默认取示波器通道源
  --scope <scopeId>       指定使用哪个示波器的通道作为默认信号
  --sample-every <整数>   CSV 采样间隔 tick，默认 1
  --list-signals          列出所有可导出的运行时信号后退出
  --audit-layout          检查节点重叠、间距与接口方向后退出

参数覆盖：
  --set <blockId.param=值> 覆盖顶层块参数，可重复；值按 JSON 解析
  --project, -p <文件>     工程 JSON 路径（必需）
  --quiet                  只输出错误与最终文件信息
  --help, -h               显示本帮助

示例：
  npm run sim -- --project examples/buck.json --seconds 2 --csv out.csv
  npm run sim -- -p proj.json -n 40000 --signal gain.y --csv run.csv
  npm run sim -- -p proj.json -n 20000 --set pi.kp=2 --set pi.ki=80 --json result.json
  npm run sim -- -p proj.json --list-signals
  npm run sim -- -p proj.json --audit-layout

说明：
  - 仿真在命令行中按 "max" 模式尽可能快地推进。
  - 信号名使用运行时块 id；组件内部块形如 inst::gain.y，可用 --list-signals 查看。
  - 未指定 --signal 时：优先使用示波器通道源；没有示波器则默认导出顶层基础块输出。
  - 运行时出现 NaN / Inf 或块异常会立即停止，并打印元件、端口、tick、输入与参数。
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
}

interface SignalRef {
  key: string
  label: string
  block: RuntimeBlock
  portIndex: number
}

export class CliUsageError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'CliUsageError'
  }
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

function parseArgs(argv: string[]): CliOptions | 'help' {
  const options: CliOptions = {
    projectPath: '',
    signals: [],
    sampleEvery: 1,
    listSignals: false,
    auditLayout: false,
    quiet: false,
    overrides: [],
  }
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
  if (!options.projectPath) {
    throw new CliUsageError('必须提供 --project <工程.json>')
  }
  if (options.ticks !== undefined && options.seconds !== undefined) {
    throw new CliUsageError('--ticks 与 --seconds 只能二选一')
  }
  if (options.scopeId && options.signals.length > 0) {
    throw new CliUsageError('--scope 与 --signal 不能同时使用')
  }
  return options
}

function parseOverrideValue(raw: string): unknown {
  try {
    return JSON.parse(raw) as unknown
  } catch {
    return raw
  }
}

function applyOverrides(project: Project, overrides: string[]): void {
  const blocks = new Map(project.blocks.map((block) => [block.id, block]))
  for (const override of overrides) {
    const equals = override.indexOf('=')
    if (equals <= 0) {
      throw new CliUsageError(`--set 格式应为 blockId.param=值：${override}`)
    }
    const lhs = override.slice(0, equals)
    const dot = lhs.lastIndexOf('.')
    if (dot <= 0 || dot === lhs.length - 1) {
      throw new CliUsageError(`--set 格式应为 blockId.param=值：${override}`)
    }
    const blockId = lhs.slice(0, dot)
    const param = lhs.slice(dot + 1)
    const block = blocks.get(blockId)
    if (!block) {
      throw new CliUsageError(`--set 找不到顶层块 ${blockId}`)
    }
    block.params[param] = parseOverrideValue(override.slice(equals + 1))
  }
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

function resolveExplicitSignals(simulationBlocks: RuntimeBlock[], specs: string[]): SignalRef[] {
  const dedupe = new Map<string, SignalRef>()
  const result: SignalRef[] = []
  for (const spec of specs) {
    const dot = spec.lastIndexOf('.')
    if (dot <= 0 || dot === spec.length - 1) {
      throw new CliUsageError(`--signal 格式应为 blockId.port：${spec}`)
    }
    const blockId = spec.slice(0, dot)
    const port = spec.slice(dot + 1)
    const block = simulationBlocks.find((candidate) => candidate.id === blockId)
    if (!block) {
      throw new CliUsageError(`--signal 找不到运行时块 ${blockId}`)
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

  let project: Project
  try {
    const text = readFileSync(resolve(options.projectPath), 'utf8')
    project = hydrateBuiltinProject(decodeProject(text))
    applyOverrides(project, options.overrides)
    project.global = { ...project.global, mode: 'max' }
  } catch (error) {
    if (error instanceof ProjectFormatError) {
      console.error(`工程格式错误：${error.issues.join('；')}`)
    } else {
      console.error(`读取工程失败：${error instanceof Error ? error.message : String(error)}`)
    }
    return 1
  }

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

  const { simulation, issues } = compileProject(project)
  printIssues(issues, options.quiet)
  const errors = issues.filter((issue) => issue.severity === 'error')
  if (!simulation || errors.length > 0) {
    console.error(`编译失败：${errors.length} 个错误`)
    return 1
  }

  if (options.listSignals) {
    listSignals(simulation.blocks)
    return 0
  }

  const engineBlocks = simulation.blocks
  let signals: SignalRef[]
  try {
    if (options.signals.length > 0) {
      signals = resolveExplicitSignals(engineBlocks, options.signals)
    } else {
      signals = resolveScopeSignals(engineBlocks, options.scopeId)
      if (signals.length === 0 && !options.scopeId) {
        signals = resolveDefaultSignals(engineBlocks)
        if (!options.quiet && signals.length > 0) {
          console.error('未找到示波器通道，默认导出顶层基础块输出；可用 --signal 指定。')
        }
      }
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    return 1
  }
  if (signals.length === 0) {
    console.error('没有可导出的信号；请用 --signal 指定，或在工程中放置示波器。')
    return 1
  }

  const targetTicks =
    options.ticks ?? Math.max(1, Math.round((options.seconds ?? 1) * project.global.tickRate))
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

  let completed = 0
  try {
    while (completed < targetTicks) {
      const step = Math.min(options.sampleEvery, targetTicks - completed)
      simulation.advance(step)
      completed += step
      csvWriter?.writeSample(simulation.tick, simulation.tick / simulation.tickRate)
    }
  } catch (error) {
    csvWriter?.close()
    if (error instanceof SimulationError) {
      console.error(`运行错误：${error.message}`)
    } else {
      console.error(`运行错误：${error instanceof Error ? error.message : String(error)}`)
    }
    return 1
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

  const finalValues = formatFinalValues(signals)
  if (options.jsonPath) {
    const payload = {
      project: resolve(options.projectPath),
      name: project.meta.name,
      tick: simulation.tick,
      time: simulation.tick / simulation.tickRate,
      tickRate: simulation.tickRate,
      signals: finalValues,
    }
    try {
      mkdirSync(dirname(resolve(options.jsonPath)), { recursive: true })
      writeFileSync(options.jsonPath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8')
    } catch (error) {
      console.error(`写入 JSON 失败：${error instanceof Error ? error.message : String(error)}`)
      return 1
    }
  }

  if (!options.quiet) {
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
    if (options.csvPath) {
      console.log(`CSV：${resolve(options.csvPath)}（${csvRows} 行）`)
    }
    if (options.jsonPath) {
      console.log(`JSON：${resolve(options.jsonPath)}`)
    }
  }
  return 0
}
