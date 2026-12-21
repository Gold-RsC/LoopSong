import { isForcedConstexprType, PROBE_BLOCK_TYPE, type BlockDefinition } from '../blocks/catalog'
import {
  COMPONENT_BLOCK_TYPE,
  COMPONENT_DONE_PORT_ID,
  COMPONENT_INPUT_TYPE,
  COMPONENT_OUTPUT_TYPE,
  COMPONENT_PARAM_TYPE,
  COMPONENT_TRIGGER_PORT_ID,
  getDefinitionForBlock,
  getResolvedComponentParams,
  isParamBinding,
  resolveBindings,
} from '../components/definitions'
import { FUNCTION_CALL_BLOCK_TYPE } from '../functions/functionCall'
import type {
  BlockInstance,
  ComponentDefinition,
  Connection,
  FunctionModuleDefinition,
  OrderEdge,
  Project,
} from '../schema/project'

export interface ExpandedBlock {
  id: string
  type: string
  name: string
  params: Record<string, unknown>
  definition: BlockDefinition
  /** 所属组件定义 id（顶层块为空）；用于组件内部路径的运行时事件映射。 */
  originComponentId?: string
  /** 组件定义内的本地块 id（顶层块同样记录自身 id）。 */
  originLocalBlockId: string
  /** 已通过自身标记与所属组件链的 constexpr 折叠候选。 */
  constexpr: boolean
  /** 未连接输入端口的直接设定常数；组件实例的设定值会转交给内部接口别名块。 */
  inputValues?: Record<string, number>
  /**
   * 本节点自身 `__trigger` 的触发来源端点（已展开坐标）。
   * 组件内部块还会通过 scopeOwners 继承外层组件实例的作用域门控。
   */
  triggerGates: Endpoint[]
  /** 所属组件实例祖先链（全局展开 id，外层在前），用于继承触发作用域。 */
  scopeOwners: string[]
}

export interface ExpandedComponentTrigger {
  instanceId: string
  source: Endpoint
}

export interface ExpandedOrderingDep {
  sourceId: string
  targetId: string
}

export interface ComponentBinding {
  instanceId: string
  params: Record<string, unknown>
  paramSources: Array<{ paramId: string; blockId: string }>
  boundTargets: Array<{ blockId: string; paramKey: string; paramId: string }>
  /** 组件实例输入端口对应的内部 componentInput 别名块。 */
  inputTargets: Array<{ portId: string; blockId: string; port: string }>
}

export interface ExpandedProject {
  blocks: ExpandedBlock[]
  connections: Connection[]
  bindings: ComponentBinding[]
  /** 已接入 `__trigger` 的组件实例 → 其触发来源。 */
  componentTriggers: ExpandedComponentTrigger[]
  /** 组件作用域完成节点必须排在其内部全部块之后。 */
  orderingDeps: ExpandedOrderingDep[]
}

export interface Endpoint {
  blockId: string
  port: string
}

interface ExpansionResult {
  blocks: ExpandedBlock[]
  connections: Connection[]
  inputs: Map<string, Endpoint>
  outputs: Map<string, Endpoint>
  componentTriggers: ExpandedComponentTrigger[]
  orderingDeps: ExpandedOrderingDep[]
}

interface ComponentInstanceInfo {
  localBlockId: string
  instanceId: string
  name: string
  triggered: boolean
  inner: ExpansionResult
  triggerSource?: Endpoint
}

interface ExpandContext {
  components: Map<string, ComponentDefinition>
  functionModules: FunctionModuleDefinition[]
  prefix: string
  graphParams?: Record<string, unknown>
  binding?: ComponentBinding
  stack: string[]
  bindings: ComponentBinding[]
  /** 所属组件实例链是否全部标记为 constexpr；顶层为 true。 */
  constexprParent: boolean
  /** 当前正在展开的组件定义（顶层为空）。 */
  componentDef?: ComponentDefinition
  /** 外层组件实例祖先链（全局展开 id，外层在前）。 */
  scopeOwners: string[]
}

const COMPONENT_DONE_DEFINITION: BlockDefinition = {
  type: 'componentDone',
  label: '组件作用域完成',
  category: 'component',
  description: '内部系统块：表示组件实例本 tick 实际执行完成（__done）。',
  inputs: [],
  outputs: [{ id: COMPONENT_DONE_PORT_ID, label: '完成', unit: '可选', kind: 'trigger' }],
  defaultParams: {},
  fields: [],
  hidden: true,
}

export function expandProject(project: Project): ExpandedProject {
  const components = new Map(project.components.map((component) => [component.id, component]))
  const bindings: ComponentBinding[] = []
  const context: ExpandContext = {
    components,
    functionModules: project.functionModules ?? [],
    prefix: '',
    stack: [],
    bindings,
    constexprParent: true,
    scopeOwners: [],
  }
  const result = expandGraph(project.blocks, project.connections, project.orderEdges ?? [], context)
  return {
    blocks: result.blocks,
    connections: result.connections,
    bindings,
    componentTriggers: result.componentTriggers,
    orderingDeps: result.orderingDeps,
  }
}

function expandGraph(
  blocks: BlockInstance[],
  connections: Connection[],
  orderEdges: OrderEdge[],
  context: ExpandContext,
): ExpansionResult {
  const expandedBlocks: ExpandedBlock[] = []
  const expandedConnections: Connection[] = []
  const componentInstances = new Map<string, ComponentInstanceInfo>()
  const componentTriggers: ExpandedComponentTrigger[] = []
  const orderingDeps: ExpandedOrderingDep[] = []
  const componentList = Array.from(context.components.values())
  const triggeredIds = new Set(
    connections
      .filter((connection) => connection.to.port === COMPONENT_TRIGGER_PORT_ID)
      .map((connection) => connection.to.blockId),
  )

  for (const block of blocks) {
    if (block.type === COMPONENT_BLOCK_TYPE) {
      const componentId =
        typeof block.params.componentId === 'string' ? block.params.componentId : ''
      const component = context.components.get(componentId)
      if (!component) {
        throw new Error(`组件实例「${block.name}」引用的组件不存在`)
      }
      if (context.stack.includes(component.id)) {
        throw new Error(`组件「${component.name}」存在循环引用`)
      }
      const instanceId = `${context.prefix}${block.id}`
      const params = getResolvedComponentParams(block, component, context.graphParams)
      const binding: ComponentBinding = {
        instanceId,
        params,
        paramSources: [],
        boundTargets: [],
        inputTargets: [],
      }
      context.bindings.push(binding)
      const triggered = triggeredIds.has(block.id)
      const inner = expandGraph(component.blocks, component.connections, component.orderEdges ?? [], {
        ...context,
        prefix: `${instanceId}::`,
        graphParams: params,
        binding,
        stack: [...context.stack, component.id],
        // 触发门控优先于 constexpr：被触发的组件只能在触发时运行，不能折叠。
        constexprParent: context.constexprParent && block.constexpr === true && !triggered,
        componentDef: component,
        scopeOwners: [...context.scopeOwners, instanceId],
      })
      expandedBlocks.push(...inner.blocks)
      expandedConnections.push(...inner.connections)
      componentTriggers.push(...inner.componentTriggers)
      orderingDeps.push(...inner.orderingDeps)
      for (const [portId, endpoint] of inner.inputs) {
        binding.inputTargets.push({ portId, blockId: endpoint.blockId, port: endpoint.port })
      }
      componentInstances.set(block.id, {
        localBlockId: block.id,
        instanceId,
        name: component.name,
        triggered,
        inner,
      })
      continue
    }

    const triggered = triggeredIds.has(block.id)
    let definition = getDefinitionForBlock(block, componentList, context.functionModules, {
      includeDone: triggered,
    })
    if (!definition) {
      throw new Error(`元件类型「${block.type}」不存在`)
    }
    const params = resolveBindings(block.params, context.graphParams)
    if (block.type === COMPONENT_PARAM_TYPE) {
      const paramId = typeof params.paramId === 'string' ? params.paramId : ''
      params.value = context.graphParams?.[paramId] ?? 0
    }
    const expandedId = `${context.prefix}${block.id}`
    // 组件接口别名块沿用组件接口声明的信号语义（尤其是 trigger），
    // 这样冻结时引擎能识别并清空触发输出，避免残留高电平误触发下游。
    if (
      context.componentDef &&
      (block.type === COMPONENT_INPUT_TYPE || block.type === COMPONENT_OUTPUT_TYPE)
    ) {
      const portId = typeof params.portId === 'string' ? params.portId : ''
      const interfacePort =
        block.type === COMPONENT_INPUT_TYPE
          ? context.componentDef.inputs.find((port) => port.id === portId)
          : context.componentDef.outputs.find((port) => port.id === portId)
      const kind = interfacePort?.kind
      if (kind) {
        const inputId = block.type === COMPONENT_INPUT_TYPE ? 'in' : 'u'
        definition = {
          ...definition,
          inputs: definition.inputs.map((port) => (port.id === inputId ? { ...port, kind } : port)),
          outputs: definition.outputs.map((port) => (port.id === 'y' ? { ...port, kind } : port)),
        }
      }
    }
    expandedBlocks.push({
      id: expandedId,
      type: block.type,
      name: block.name,
      params,
      definition,
      ...(context.componentDef ? { originComponentId: context.componentDef.id } : {}),
      originLocalBlockId: block.id,
      inputValues: block.inputValues ? { ...block.inputValues } : undefined,
      // 常量源固定折叠；组件接口随已标记的组件链折叠；
      // 普通块需要自身标记，且所在组件链均已标记；被触发的块不能折叠。
      // 接入 __trigger 的块必须留在作用域调度中（即使本身是常量源），否则
      // 无法正确输出 __done 与遵守冻结语义。
      constexpr:
        !triggered &&
        (isForcedConstexprType(block.type) ||
          (block.type !== FUNCTION_CALL_BLOCK_TYPE &&
            block.type !== PROBE_BLOCK_TYPE &&
            context.constexprParent &&
            (block.type === COMPONENT_INPUT_TYPE ||
              block.type === COMPONENT_OUTPUT_TYPE ||
              block.constexpr === true))),
      triggerGates: [],
      scopeOwners: [...context.scopeOwners],
    })

    if (context.binding) {
      if (block.type === COMPONENT_PARAM_TYPE) {
        const paramId = typeof params.paramId === 'string' ? params.paramId : ''
        context.binding.paramSources.push({ paramId, blockId: expandedId })
      }
      for (const [paramKey, value] of Object.entries(block.params)) {
        if (isParamBinding(value)) {
          context.binding.boundTargets.push({
            blockId: expandedId,
            paramKey,
            paramId: value.$param,
          })
        }
      }
    }
  }

  const inputMap = new Map<string, Endpoint>()
  const outputMap = new Map<string, Endpoint>()
  for (const block of expandedBlocks) {
    if (block.type === COMPONENT_INPUT_TYPE) {
      const portId = typeof block.params.portId === 'string' ? block.params.portId : ''
      if (portId) {
        inputMap.set(portId, { blockId: block.id, port: 'in' })
      }
    } else if (block.type === COMPONENT_OUTPUT_TYPE) {
      const portId = typeof block.params.portId === 'string' ? block.params.portId : ''
      if (portId) {
        outputMap.set(portId, { blockId: block.id, port: 'y' })
      }
    }
  }

  const blocksById = new Map(blocks.map((block) => [block.id, block]))
  const expandedById = new Map(expandedBlocks.map((block) => [block.id, block]))

  const resolveSourceEndpoint = (
    sourceBlock: BlockInstance,
    port: string,
  ): Endpoint | undefined => {
    if (sourceBlock.type === COMPONENT_BLOCK_TYPE) {
      const instance = componentInstances.get(sourceBlock.id)
      if (!instance) {
        return undefined
      }
      if (port === COMPONENT_DONE_PORT_ID) {
        return { blockId: instance.instanceId, port: COMPONENT_DONE_PORT_ID }
      }
      return instance.inner.outputs.get(port)
    }
    return { blockId: `${context.prefix}${sourceBlock.id}`, port }
  }

  for (const connection of connections) {
    const sourceBlock = blocksById.get(connection.from.blockId)
    const targetBlock = blocksById.get(connection.to.blockId)
    if (!sourceBlock || !targetBlock) {
      continue
    }

    const source = resolveSourceEndpoint(sourceBlock, connection.from.port)

    if (connection.to.port === COMPONENT_TRIGGER_PORT_ID) {
      if (!source) {
        continue
      }
      if (targetBlock.type === COMPONENT_BLOCK_TYPE) {
        const instance = componentInstances.get(targetBlock.id)
        if (instance) {
          instance.triggerSource = source
        }
      } else {
        const targetExpanded = expandedById.get(`${context.prefix}${targetBlock.id}`)
        targetExpanded?.triggerGates.push(source)
      }
      continue
    }

    let target: Endpoint | undefined
    if (targetBlock.type === COMPONENT_BLOCK_TYPE) {
      target = componentInstances.get(targetBlock.id)?.inner.inputs.get(connection.to.port)
    } else {
      target = {
        blockId: `${context.prefix}${targetBlock.id}`,
        port: connection.to.port,
      }
    }

    if (!source || !target) {
      continue
    }
    expandedConnections.push({
      id: `${context.prefix}${connection.id}`,
      from: { blockId: source.blockId, port: source.port },
      to: { blockId: target.blockId, port: target.port },
    })
  }

  // 被触发的组件实例生成一个系统完成节点（__done）：继承外层作用域并受自身
  // __trigger 门控；内部全部块执行完成后才轮到完成节点，随后才驱动下游作用域。
  for (const instance of componentInstances.values()) {
    if (!instance.triggered) {
      continue
    }
    const triggerSource = instance.triggerSource
    const doneBlock: ExpandedBlock = {
      id: instance.instanceId,
      type: 'componentDone',
      name: `${instance.name} · 完成`,
      params: { componentId: instance.localBlockId },
      definition: COMPONENT_DONE_DEFINITION,
      originLocalBlockId: '__done',
      constexpr: false,
      triggerGates: triggerSource ? [triggerSource] : [],
      scopeOwners: [...context.scopeOwners],
    }
    expandedBlocks.push(doneBlock)
    if (triggerSource) {
      componentTriggers.push({ instanceId: instance.instanceId, source: triggerSource })
    }
    for (const innerBlock of instance.inner.blocks) {
      orderingDeps.push({ sourceId: innerBlock.id, targetId: instance.instanceId })
    }
  }

  // 顺序连线：普通节点直接映射到运行时块；组件实例作为复合端点展开为
  // 其内部全部已展开块（含触发完成节点），保证整体先于 / 后于对端节点。
  const endpointRuntimeIds = (localId: string): string[] => {
    const block = blocksById.get(localId)
    if (!block) {
      return []
    }
    if (block.type === COMPONENT_BLOCK_TYPE) {
      const instance = componentInstances.get(localId)
      if (!instance) {
        return []
      }
      const ids = instance.inner.blocks.map((entry) => entry.id)
      if (instance.triggered) {
        ids.push(instance.instanceId)
      }
      return ids
    }
    return [`${context.prefix}${localId}`]
  }
  for (const edge of orderEdges) {
    if (edge.from === edge.to) {
      continue
    }
    const sources = endpointRuntimeIds(edge.from)
    const targets = endpointRuntimeIds(edge.to)
    for (const sourceId of sources) {
      for (const targetId of targets) {
        if (sourceId !== targetId) {
          orderingDeps.push({ sourceId, targetId })
        }
      }
    }
  }

  // 组件实例的输入端口若未接线且设置了直接设定值，把它交给内部对应的
  // componentInput 别名块；接线时该设定值自动停用。
  const connectedPorts = new Set(
    connections.map((connection) => `${connection.to.blockId}:${connection.to.port}`),
  )
  for (const block of blocks) {
    if (block.type !== COMPONENT_BLOCK_TYPE || !block.inputValues) {
      continue
    }
    const expansion = componentInstances.get(block.id)
    if (!expansion) {
      continue
    }
    for (const [portId, value] of Object.entries(block.inputValues)) {
      if (!Number.isFinite(value) || connectedPorts.has(`${block.id}:${portId}`)) {
        continue
      }
      const target = expansion.inner.inputs.get(portId)
      const targetBlock = target ? expandedById.get(target.blockId) : undefined
      if (!target || !targetBlock) {
        continue
      }
      targetBlock.inputValues = {
        ...(targetBlock.inputValues ?? {}),
        [target.port]: value,
      }
    }
  }

  return {
    blocks: expandedBlocks,
    connections: expandedConnections,
    inputs: inputMap,
    outputs: outputMap,
    componentTriggers,
    orderingDeps,
  }
}
