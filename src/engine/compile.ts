import { resolveParams } from '../blocks/catalog'
import { COMPONENT_DONE_PORT_ID, COMPONENT_TRIGGER_PORT_ID } from '../components/definitions'
import type { Connection, Project } from '../schema/project'
import { hasErrors, validateProject, type ValidationIssue } from '../schema/validate'
import { createRuntimeBlock } from './blocks/factory'
import { expandProject } from './expand'
import type { RuntimeBlock } from './runtime'
import { Simulation } from './simulation'
import type { SimulationTraceSink } from './trace'
import { FunctionModuleHost } from './functionRuntime'

export interface RuntimeBlockOrigin {
  runtimeId: string
  componentId?: string
  localBlockId: string
}

export interface Compilation {
  simulation: Simulation | null
  issues: ValidationIssue[]
  /** 运行时块与组件定义本地块的映射（用于运行时组件内部参数事件）。 */
  origins: RuntimeBlockOrigin[]
}

export interface CompileOptions {
  traceSink?: SimulationTraceSink
}

export function compileProject(project: Project, options: CompileOptions = {}): Compilation {
  const issues = validateProject(project)
  if (hasErrors(issues)) {
    return { simulation: null, issues, origins: [] }
  }

  let expanded
  try {
    expanded = expandProject(project)
  } catch (error) {
    issues.push({
      severity: 'error',
      message: error instanceof Error ? error.message : '组件展开失败',
    })
    return { simulation: null, issues, origins: [] }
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
      if (port.kind === 'trigger' || port.id === COMPONENT_DONE_PORT_ID) {
        runtime.triggerOutputIndices.push(index)
      }
      if (port.id === COMPONENT_DONE_PORT_ID) {
        runtime.doneOutputIndex = index
      }
    }

    runtimeBlocks.push(runtime)
  }

  if (hasErrors(issues)) {
    return { simulation: null, issues, origins: [] }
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
  const componentTriggerSource = new Map(
    expanded.componentTriggers.map((entry) => [entry.instanceId, entry.source]),
  )
  const orderDeps: Array<{ sourceId: string; targetId: string }> = []

  for (const expandedBlock of expanded.blocks) {
    const runtime = runtimeById.get(expandedBlock.id)
    if (!runtime) {
      continue
    }
    const gates = [...expandedBlock.triggerGates]
    for (const ownerId of expandedBlock.scopeOwners) {
      const source = componentTriggerSource.get(ownerId)
      if (source) {
        gates.push(source)
      }
    }
    const seen = new Set<number>()
    for (const gate of gates) {
      const offset = outputIndex.get(`${gate.blockId}:${gate.port}`)
      if (offset === undefined || seen.has(offset)) {
        continue
      }
      seen.add(offset)
      runtime.scopeGates.push(offset)
      const owner = signalOwner[offset]
      if (owner && owner !== runtime.id) {
        orderDeps.push({ sourceId: owner, targetId: runtime.id })
      }
    }
  }
  for (const dep of expanded.orderingDeps) {
    if (dep.sourceId !== dep.targetId) {
      orderDeps.push(dep)
    }
  }

  try {
    markTopology(runtimeBlocks, expanded.connections, inputPortIndex, orderDeps)
  } catch (error) {
    issues.push({
      severity: 'error',
      message: error instanceof Error ? error.message : '拓扑排序失败',
    })
    return { simulation: null, issues, origins: [] }
  }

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
      inputValueHandlers,
      () => functionHost.clear(),
      (moduleId, instanceId, initArgs) =>
        functionHost.updateInstanceInitArgs(moduleId, instanceId, initArgs),
      options.traceSink,
    ),
    issues,
    origins: expanded.blocks.map((block) => ({
      runtimeId: block.id,
      ...(block.originComponentId ? { componentId: block.originComponentId } : {}),
      localBlockId: block.originLocalBlockId,
    })),
  }
}

/**
 * 对运行时块做拓扑排序：无环连线在同 tick 即时传播；
 * DFS 遇到数据回边时把该输入标记为“上一 tick”，用于纯数据反馈环。
 * 触发门控边与组件作用域完成顺序边不参与延迟：若它们成环，直接报错
 * （触发不是数据，不允许回边）。
 */
export function markTopology(
  runtimeBlocks: RuntimeBlock[],
  connections: Connection[],
  inputPortIndex: Map<string, number>,
  orderDeps: Array<{ sourceId: string; targetId: string }> = [],
): void {
  const byId = new Map(runtimeBlocks.map((block) => [block.id, block]))
  const outgoing = new Map<
    string,
    Array<{ target: RuntimeBlock; inputIndex: number; order: boolean }>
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
    edges.push({ target, inputIndex, order: false })
    outgoing.set(source.id, edges)
  }

  for (const dependency of orderDeps) {
    const source = byId.get(dependency.sourceId)
    const target = byId.get(dependency.targetId)
    if (!source || !target) {
      continue
    }
    const edges = outgoing.get(source.id) ?? []
    edges.push({ target, inputIndex: -1, order: true })
    outgoing.set(source.id, edges)
  }

  const state = new Map<string, 0 | 1 | 2>()
  const stack: string[] = []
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
    stack.push(block.id)
    for (const edge of outgoing.get(block.id) ?? []) {
      const targetState = state.get(edge.target.id) ?? 0
      if (edge.order) {
        if (targetState === 1) {
          const start = stack.indexOf(edge.target.id)
          const path = [...stack.slice(Math.max(0, start)), edge.target.id].join(' → ')
          throw new Error(`触发依赖形成环路，无法确定执行顺序：${path}`)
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
    stack.pop()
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
