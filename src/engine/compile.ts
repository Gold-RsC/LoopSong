import { resolveParams } from '../blocks/catalog'
import { COMPONENT_TRIGGER_PORT_ID } from '../components/definitions'
import type { Connection, Project } from '../schema/project'
import { hasErrors, validateProject, type ValidationIssue } from '../schema/validate'
import { createRuntimeBlock } from './blocks/factory'
import { expandProject } from './expand'
import type { RuntimeBlock, TriggerGroupRuntime } from './runtime'
import { Simulation } from './simulation'
import { FunctionModuleHost } from './functionRuntime'

export interface Compilation {
  simulation: Simulation | null
  issues: ValidationIssue[]
}

export function compileProject(project: Project): Compilation {
  const issues = validateProject(project)
  if (hasErrors(issues)) {
    return { simulation: null, issues }
  }

  let expanded
  try {
    expanded = expandProject(project)
  } catch (error) {
    issues.push({
      severity: 'error',
      message: error instanceof Error ? error.message : '组件展开失败',
    })
    return { simulation: null, issues }
  }

  const functionHost = new FunctionModuleHost(
    project.functionModules ?? [],
    project.functionInstances ?? [],
    project.global.tickRate,
  )

  const outputIndex = new Map<string, number>()
  const signalOwner: string[] = []
  let signalCount = 0
  for (const block of expanded.blocks) {
    for (const port of block.definition.outputs) {
      outputIndex.set(`${block.id}:${port.id}`, signalCount)
      signalOwner[signalCount] = block.id
      signalCount += 1
    }
  }

  const incoming = new Map<string, { blockId: string; port: string }>()
  for (const connection of expanded.connections) {
    incoming.set(`${connection.to.blockId}:${connection.to.port}`, connection.from)
  }

  const inputPortIndex = new Map<string, number>()
  const runtimeBlocks: RuntimeBlock[] = []
  for (const block of expanded.blocks) {
    const definition = block.definition
    const resolvedParams = resolveParams(definition, block.params)
    const wired = definition.inputs.map((port) => incoming.has(`${block.id}:${port.id}`))
    const inputValues = block.inputValues ?? {}
    const legacyDefaults = definition.inputs.map((port) => {
      const paramKey = definition.inputParamMap?.[port.id]
      if (!paramKey || !Object.prototype.hasOwnProperty.call(block.params, paramKey)) {
        return undefined
      }
      const value = block.params[paramKey]
      return typeof value === 'number' && Number.isFinite(value) ? value : undefined
    })
    const fallbackValues = definition.inputs.map((port, index) => {
      if (port.id === COMPONENT_TRIGGER_PORT_ID) {
        return undefined
      }
      if (Object.prototype.hasOwnProperty.call(inputValues, port.id)) {
        const value = inputValues[port.id]
        return typeof value === 'number' && Number.isFinite(value) ? value : undefined
      }
      return legacyDefaults[index]
    })
    const fallbackActive = definition.inputs.map(
      (_port, index) => !wired[index] && fallbackValues[index] !== undefined,
    )
    const connected = definition.inputs.map((_, index) => wired[index] || fallbackActive[index])

    let runtime: RuntimeBlock
    try {
      runtime = createRuntimeBlock({
        id: block.id,
        type: block.type,
        name: block.name,
        params: resolvedParams,
        tickRate: project.global.tickRate,
        inputs: definition.inputs,
        outputs: definition.outputs,
        connected,
        functionHost,
      })
    } catch (error) {
      issues.push({
        severity: 'error',
        message: error instanceof Error ? error.message : '元件创建失败',
        blockId: block.id,
      })
      continue
    }

    runtime.constexpr = block.constexpr

    for (let index = 0; index < definition.inputs.length; index += 1) {
      const port = definition.inputs[index]
      const key = `${block.id}:${port.id}`
      inputPortIndex.set(key, index)
      const source = incoming.get(key)
      const sourceIndex = source ? outputIndex.get(`${source.blockId}:${source.port}`) : undefined
      runtime.inputSources[index] = sourceIndex ?? -1
      runtime.inputFallbackAllowed[index] = port.id !== COMPONENT_TRIGGER_PORT_ID
      runtime.inputFallbackDefaults[index] = legacyDefaults[index] ?? 0
      runtime.inputFallbackHasDefault[index] = legacyDefaults[index] !== undefined
      runtime.inputFallbackActive[index] = fallbackActive[index]
      if (fallbackActive[index]) {
        runtime.inputFallbacks[index] = fallbackValues[index] ?? 0
      }
    }

    for (let index = 0; index < definition.outputs.length; index += 1) {
      const port = definition.outputs[index]
      runtime.outputOffsets[index] = outputIndex.get(`${block.id}:${port.id}`) ?? -1
    }

    runtimeBlocks.push(runtime)
  }

  if (hasErrors(issues)) {
    return { simulation: null, issues }
  }

  // constexpr 折叠：只有输入全部来自常数源的候选块才会真正退出调度。
  // 常数源包括参数固定的元件，以及已经折叠的 constexpr 输出。
  const constantBlocks = new Set<string>()
  for (const runtime of runtimeBlocks) {
    if (runtime.type === 'constant' || runtime.type === 'componentParam') {
      constantBlocks.add(runtime.id)
    }
  }
  let constexprChanged = true
  while (constexprChanged) {
    constexprChanged = false
    for (const runtime of runtimeBlocks) {
      if (!runtime.constexpr || constantBlocks.has(runtime.id)) {
        continue
      }
      let allConstant = true
      for (let index = 0; index < runtime.inputSources.length; index += 1) {
        const source = runtime.inputSources[index]
        if (source < 0) {
          continue
        }
        const owner = signalOwner[source]
        if (!owner || !constantBlocks.has(owner)) {
          allConstant = false
          break
        }
      }
      if (allConstant) {
        constantBlocks.add(runtime.id)
        constexprChanged = true
      }
    }
  }
  for (const runtime of runtimeBlocks) {
    runtime.constexpr = runtime.constexpr && constantBlocks.has(runtime.id)
  }

  const runtimeById = new Map(runtimeBlocks.map((block) => [block.id, block]))
  const triggerGroupRuntimes = new Map<string, TriggerGroupRuntime>()
  for (const group of expanded.triggerGroups) {
    const sourceOffset = outputIndex.get(`${group.source.blockId}:${group.source.port}`)
    if (sourceOffset === undefined) {
      continue
    }
    triggerGroupRuntimes.set(group.id, {
      id: group.id,
      sourceOffset,
      delayed: false,
    })
  }

  const triggerDeps: Array<{ sourceId: string; targetId: string; groupId: string }> = []
  for (const group of expanded.triggerGroups) {
    if (!triggerGroupRuntimes.has(group.id)) {
      continue
    }
    for (const memberId of group.members) {
      const member = runtimeById.get(memberId)
      if (!member) {
        continue
      }
      member.triggerGroups.push(group.id)
      triggerDeps.push({
        sourceId: group.source.blockId,
        targetId: memberId,
        groupId: group.id,
      })
    }
  }

  markTopology(
    runtimeBlocks,
    expanded.connections,
    inputPortIndex,
    triggerDeps,
    triggerGroupRuntimes,
  )

  const paramHandlers = new Map<string, (patch: Record<string, unknown>) => void>()
  const inputValueHandlers = new Map<string, (inputValues: Record<string, number>) => void>()
  for (const binding of expanded.bindings) {
    paramHandlers.set(binding.instanceId, (patch) => {
      binding.params = { ...binding.params, ...patch }
      for (const source of binding.paramSources) {
        const runtime = runtimeById.get(source.blockId)
        if (!runtime) {
          continue
        }
        runtime.params = {
          ...runtime.params,
          value: binding.params[source.paramId] ?? 0,
        }
        runtime.onParamsChanged?.(runtime.params)
      }
      for (const target of binding.boundTargets) {
        const runtime = runtimeById.get(target.blockId)
        if (!runtime) {
          continue
        }
        runtime.params = {
          ...runtime.params,
          [target.paramKey]: binding.params[target.paramId],
        }
        runtime.onParamsChanged?.(runtime.params)
      }
    })
    inputValueHandlers.set(binding.instanceId, (inputValues) => {
      for (const target of binding.inputTargets) {
        const runtime = runtimeById.get(target.blockId)
        if (!runtime) {
          continue
        }
        const index = runtime.inputPortIds.indexOf(target.port)
        if (index < 0) {
          continue
        }
        const wired = (runtime.inputSources[index] ?? -1) >= 0
        const raw = inputValues[target.portId]
        const active =
          (runtime.inputFallbackAllowed[index] ?? true) &&
          !wired &&
          typeof raw === 'number' &&
          Number.isFinite(raw)
        runtime.inputFallbackActive[index] = active
        runtime.inputFallbacks[index] = active ? raw : 0
        runtime.inputConnected[index] = wired || active
      }
    })
  }

  return {
    simulation: new Simulation(
      runtimeBlocks,
      project.global.tickRate,
      paramHandlers,
      Array.from(triggerGroupRuntimes.values()),
      inputValueHandlers,
      () => functionHost.clear(),
    ),
    issues,
  }
}

/**
 * 对运行时块做拓扑排序：无环连线在同 tick 即时传播；
 * DFS 遇到回边时把该输入标记为“上一 tick”，用于反馈环。
 * 触发源到触发组内部块的控制边也参与排序；若形成环，该组退化为上一 tick 触发。
 */
export function markTopology(
  runtimeBlocks: RuntimeBlock[],
  connections: Connection[],
  inputPortIndex: Map<string, number>,
  triggerDeps: Array<{ sourceId: string; targetId: string; groupId: string }> = [],
  triggerGroups: Map<string, TriggerGroupRuntime> = new Map(),
): void {
  const byId = new Map(runtimeBlocks.map((block) => [block.id, block]))
  const outgoing = new Map<
    string,
    Array<{ target: RuntimeBlock; inputIndex: number; groupId?: string }>
  >()

  for (const connection of connections) {
    const source = byId.get(connection.from.blockId)
    const target = byId.get(connection.to.blockId)
    if (!source || !target) {
      continue
    }
    // z⁻¹ 的输入在 tick 末采样，不参与组合拓扑排序；这样反馈环由显式延迟断开。
    if (target.type === 'unitDelay') {
      continue
    }
    const inputIndex = inputPortIndex.get(`${target.id}:${connection.to.port}`) ?? -1
    if (inputIndex < 0) {
      continue
    }
    const edges = outgoing.get(source.id) ?? []
    edges.push({ target, inputIndex })
    outgoing.set(source.id, edges)
  }

  for (const dependency of triggerDeps) {
    const source = byId.get(dependency.sourceId)
    const target = byId.get(dependency.targetId)
    if (!source || !target) {
      continue
    }
    const edges = outgoing.get(source.id) ?? []
    edges.push({ target, inputIndex: -1, groupId: dependency.groupId })
    outgoing.set(source.id, edges)
  }

  const state = new Map<string, 0 | 1 | 2>()
  const order: RuntimeBlock[] = []
  const visit = (block: RuntimeBlock): void => {
    const current = state.get(block.id) ?? 0
    if (current === 2) {
      return
    }
    if (current === 1) {
      return
    }
    state.set(block.id, 1)
    for (const edge of outgoing.get(block.id) ?? []) {
      const targetState = state.get(edge.target.id) ?? 0
      if (edge.groupId) {
        if (targetState === 1) {
          const group = triggerGroups.get(edge.groupId)
          if (group) {
            group.delayed = true
          }
        } else if (targetState === 0) {
          visit(edge.target)
        }
        continue
      }
      if (targetState === 1) {
        edge.target.inputDelayed[edge.inputIndex] = true
      } else if (targetState === 0) {
        visit(edge.target)
      }
    }
    state.set(block.id, 2)
    order.push(block)
  }

  for (const block of runtimeBlocks) {
    if ((state.get(block.id) ?? 0) === 0) {
      visit(block)
    }
  }

  order.reverse()
  for (let index = 0; index < order.length; index += 1) {
    order[index].topoIndex = index
  }
}
