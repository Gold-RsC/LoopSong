/** 共享层：信号选择（--signal / 示波器 / 默认）、别名解析与信号列表。 */
import { expandProject } from '../../engine/expand'
import type { RuntimeBlock } from '../../engine/runtime'
import { resolveSignalSpec } from '../../engine/signalAliases'
import type { Project } from '../../schema/project'
import type { CliOptions, SignalRef } from '../options/types'
import { CliUsageError } from '../options/usage'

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

export function resolveSignalsForSimulation(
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

export function listSignals(simulationBlocks: RuntimeBlock[]): void {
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

export function buildSignalListPayload(project: Project, blocks: RuntimeBlock[]) {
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
