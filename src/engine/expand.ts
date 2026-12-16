import { isForcedConstexprType, PROBE_BLOCK_TYPE, type BlockDefinition } from '../blocks/catalog'
import {
  COMPONENT_BLOCK_TYPE,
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
  Project,
} from '../schema/project'

export interface ExpandedBlock {
  id: string
  type: string
  name: string
  params: Record<string, unknown>
  definition: BlockDefinition
  /** 已通过自身标记与所属组件链的 constexpr 折叠候选。 */
  constexpr: boolean
  /** 未连接输入端口的直接设定常数；组件实例的设定值会转交给内部接口别名块。 */
  inputValues?: Record<string, number>
}

export interface ComponentBinding {
  instanceId: string
  params: Record<string, unknown>
  paramSources: Array<{ paramId: string; blockId: string }>
  boundTargets: Array<{ blockId: string; paramKey: string; paramId: string }>
  /** 组件实例输入端口对应的内部 componentInput 别名块。 */
  inputTargets: Array<{ portId: string; blockId: string; port: string }>
}

export interface ExpandedTriggerGroup {
  id: string
  source: { blockId: string; port: string }
  members: string[]
}

export interface ExpandedProject {
  blocks: ExpandedBlock[]
  connections: Connection[]
  bindings: ComponentBinding[]
  triggerGroups: ExpandedTriggerGroup[]
}

interface Endpoint {
  blockId: string
  port: string
}

interface ExpansionResult {
  blocks: ExpandedBlock[]
  connections: Connection[]
  inputs: Map<string, Endpoint>
  outputs: Map<string, Endpoint>
  triggerGroups: ExpandedTriggerGroup[]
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
}

interface InstanceExpansion {
  result: ExpansionResult
  binding: ComponentBinding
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
  }
  const result = expandGraph(project.blocks, project.connections, context)
  return {
    blocks: result.blocks,
    connections: result.connections,
    bindings,
    triggerGroups: result.triggerGroups,
  }
}

function expandGraph(
  blocks: BlockInstance[],
  connections: Connection[],
  context: ExpandContext,
): ExpansionResult {
  const expandedBlocks: ExpandedBlock[] = []
  const expandedConnections: Connection[] = []
  const instanceExpansions = new Map<string, InstanceExpansion>()
  const triggerGroups: ExpandedTriggerGroup[] = []
  const componentList = Array.from(context.components.values())
  const pendingTriggerGroups = new Map<
    string,
    { id: string; members: string[]; source?: Endpoint }
  >()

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
      const params = getResolvedComponentParams(block, component)
      const binding: ComponentBinding = {
        instanceId,
        params,
        paramSources: [],
        boundTargets: [],
        inputTargets: [],
      }
      context.bindings.push(binding)
      const triggered = connections.some(
        (connection) =>
          connection.to.blockId === block.id && connection.to.port === COMPONENT_TRIGGER_PORT_ID,
      )
      const inner = expandGraph(component.blocks, component.connections, {
        ...context,
        prefix: `${instanceId}::`,
        graphParams: params,
        binding,
        stack: [...context.stack, component.id],
        // 触发门控优先于 constexpr：被触发的组件只能在触发时运行，不能折叠。
        constexprParent: context.constexprParent && block.constexpr === true && !triggered,
      })
      expandedBlocks.push(...inner.blocks)
      expandedConnections.push(...inner.connections)
      triggerGroups.push(...inner.triggerGroups)
      for (const [portId, endpoint] of inner.inputs) {
        binding.inputTargets.push({ portId, blockId: endpoint.blockId, port: endpoint.port })
      }
      instanceExpansions.set(block.id, { result: inner, binding })
      if (triggered) {
        pendingTriggerGroups.set(block.id, {
          id: `${instanceId}::trigger`,
          members: inner.blocks.map((entry) => entry.id),
        })
      }
      continue
    }

    const definition = getDefinitionForBlock(block, componentList, context.functionModules)
    if (!definition) {
      throw new Error(`元件类型「${block.type}」不存在`)
    }
    const params = resolveBindings(block.params, context.graphParams)
    if (block.type === COMPONENT_PARAM_TYPE) {
      const paramId = typeof params.paramId === 'string' ? params.paramId : ''
      params.value = context.graphParams?.[paramId] ?? 0
    }
    const expandedId = `${context.prefix}${block.id}`
    const triggered = connections.some(
      (connection) =>
        connection.to.blockId === block.id && connection.to.port === COMPONENT_TRIGGER_PORT_ID,
    )
    expandedBlocks.push({
      id: expandedId,
      type: block.type,
      name: block.name,
      params,
      definition,
      inputValues: block.inputValues ? { ...block.inputValues } : undefined,
      // 常量源固定折叠；组件接口随已标记的组件链折叠；
      // 普通块需要自身标记，且所在组件链均已标记；被触发的块不能折叠。
      constexpr:
        isForcedConstexprType(block.type) ||
        (!triggered &&
          block.type !== FUNCTION_CALL_BLOCK_TYPE &&
          block.type !== PROBE_BLOCK_TYPE &&
          context.constexprParent &&
          (block.type === COMPONENT_INPUT_TYPE ||
            block.type === COMPONENT_OUTPUT_TYPE ||
            block.constexpr === true)),
    })
    if (triggered) {
      pendingTriggerGroups.set(block.id, {
        id: `${expandedId}::trigger`,
        members: [expandedId],
      })
    }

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

  for (const connection of connections) {
    const sourceBlock = blocks.find((block) => block.id === connection.from.blockId)
    const targetBlock = blocks.find((block) => block.id === connection.to.blockId)
    if (!sourceBlock || !targetBlock) {
      continue
    }

    let source: Endpoint | undefined
    if (sourceBlock.type === COMPONENT_BLOCK_TYPE) {
      source = instanceExpansions.get(sourceBlock.id)?.result.outputs.get(connection.from.port)
    } else {
      source = {
        blockId: `${context.prefix}${sourceBlock.id}`,
        port: connection.from.port,
      }
    }

    if (connection.to.port === COMPONENT_TRIGGER_PORT_ID) {
      const pending = pendingTriggerGroups.get(targetBlock.id)
      if (source && pending) {
        pending.source = source
      }
      continue
    }

    let target: Endpoint | undefined
    if (targetBlock.type === COMPONENT_BLOCK_TYPE) {
      target = instanceExpansions.get(targetBlock.id)?.result.inputs.get(connection.to.port)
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

  // 组件实例的输入端口若未接线且设置了直接设定值，把它交给内部对应的
  // componentInput 别名块；接线时该设定值自动停用。
  const connectedPorts = new Set(
    connections.map((connection) => `${connection.to.blockId}:${connection.to.port}`),
  )
  const expandedById = new Map(expandedBlocks.map((entry) => [entry.id, entry]))
  for (const block of blocks) {
    if (block.type !== COMPONENT_BLOCK_TYPE || !block.inputValues) {
      continue
    }
    const expansion = instanceExpansions.get(block.id)
    if (!expansion) {
      continue
    }
    for (const [portId, value] of Object.entries(block.inputValues)) {
      if (!Number.isFinite(value) || connectedPorts.has(`${block.id}:${portId}`)) {
        continue
      }
      const target = expansion.result.inputs.get(portId)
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

  for (const pending of pendingTriggerGroups.values()) {
    if (!pending.source) {
      continue
    }
    triggerGroups.push({
      id: pending.id,
      source: pending.source,
      members: pending.members,
    })
  }

  return {
    blocks: expandedBlocks,
    connections: expandedConnections,
    inputs: inputMap,
    outputs: outputMap,
    triggerGroups,
  }
}
