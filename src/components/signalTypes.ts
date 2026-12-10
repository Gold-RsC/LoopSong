import type { BlockDefinition } from '../blocks/catalog'
import type { BlockInstance, ComponentDefinition, Connection } from '../schema/project'
import {
  COMPONENT_BLOCK_TYPE,
  COMPONENT_INPUT_TYPE,
  COMPONENT_OUTPUT_TYPE,
  COMPONENT_TRIGGER_PORT_ID,
  getDefinitionForBlock,
} from './definitions'

/**
 * UI 侧的信号类型推导。
 *
 * 类型不是写在端口上的固定标签，而是从信号的实际来源推导：
 * - 比较 / 与 / 或 / 非 / 异或的输出按定义一定是 bool；
 * - bool 经过乘法、除法、选择、绝对值、采样保持、单位延迟等保持 0/1 的运算后仍是 bool；
 * - 触发输出元件产生 trigger；
 * - 任意输出接到组件触发输入后，在这条连接上承担 trigger 角色。
 *
 * 引擎运行时仍然只处理 Float64，不依赖这些类型。
 */
export type SignalType = 'number' | 'bool' | 'trigger'

type InferredType = 'unknown' | SignalType

const GRAPH_CACHE = new WeakMap<
  object,
  WeakMap<object, WeakMap<object, Map<string, SignalType>>>
>()
const COMPONENT_OUTPUT_CACHE = new WeakMap<
  ComponentDefinition,
  Map<string, Map<string, InferredType>>
>()

function joinType(previous: InferredType, next: InferredType): InferredType {
  if (previous === 'unknown') {
    return next
  }
  if (next === 'unknown') {
    return previous
  }
  if (previous === next) {
    return previous
  }
  return 'number'
}

function isBooleanLike(type: InferredType | undefined): type is 'bool' | 'trigger' {
  return type === 'bool' || type === 'trigger'
}

function numericParam(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function isZeroOrOne(value: number | null): boolean {
  return value === 0 || value === 1
}

function outputMap(
  definition: BlockDefinition,
  type: InferredType,
): Map<string, InferredType> {
  const result = new Map<string, InferredType>()
  for (const port of definition.outputs) {
    result.set(port.id, type)
  }
  return result
}

function booleanOutput(
  definition: BlockDefinition,
  source: InferredType | undefined,
): Map<string, InferredType> {
  return outputMap(definition, source === 'trigger' ? 'trigger' : 'bool')
}

function inferBlockOutputs(
  block: BlockInstance,
  definition: BlockDefinition,
  inputTypes: Map<string, InferredType>,
  graphInputTypes: Map<string, InferredType> | undefined,
  components: ComponentDefinition[],
  stack: Set<string>,
): Map<string, InferredType> {
  if (block.type === COMPONENT_BLOCK_TYPE) {
    const componentId =
      typeof block.params.componentId === 'string' ? block.params.componentId : ''
    const component = components.find((entry) => entry.id === componentId)
    if (!component) {
      return outputMap(definition, 'unknown')
    }
    const componentInputTypes = new Map<string, InferredType>()
    for (const input of component.inputs) {
      componentInputTypes.set(input.id, inputTypes.get(input.id) ?? 'unknown')
    }
    const inferred = inferComponentOutputs(component, components, componentInputTypes, stack)
    const result = new Map<string, InferredType>()
    for (const port of definition.outputs) {
      result.set(port.id, inferred.get(port.id) ?? 'unknown')
    }
    return result
  }

  if (block.type === COMPONENT_INPUT_TYPE) {
    const portId = typeof block.params.portId === 'string' ? block.params.portId : ''
    return outputMap(definition, graphInputTypes?.get(portId) ?? 'unknown')
  }

  if (block.type === COMPONENT_OUTPUT_TYPE) {
    return outputMap(definition, inputTypes.get('u') ?? 'unknown')
  }

  switch (block.type) {
    case 'compare':
    case 'and':
    case 'or':
    case 'not':
    case 'xor':
      return outputMap(definition, 'bool')

    case 'triggerOut':
      return outputMap(definition, 'trigger')

    case 'multiply':
    case 'divide': {
      const a = inputTypes.get('a')
      const b = inputTypes.get('b')
      if (a === 'number' || b === 'number') {
        return outputMap(definition, 'number')
      }
      if (isBooleanLike(a) && isBooleanLike(b)) {
        return outputMap(definition, 'bool')
      }
      return outputMap(definition, 'unknown')
    }

    case 'select':
    case 'min':
    case 'max': {
      const a = inputTypes.get('a')
      const b = inputTypes.get('b')
      if (a === 'number' || b === 'number') {
        return outputMap(definition, 'number')
      }
      if (isBooleanLike(a) && isBooleanLike(b)) {
        return outputMap(definition, 'bool')
      }
      return outputMap(definition, 'unknown')
    }

    case 'abs':
    case 'round':
    case 'sqrt':
    case 'sign': {
      const input = inputTypes.get('u')
      if (input === 'unknown') {
        return outputMap(definition, 'unknown')
      }
      return isBooleanLike(input)
        ? booleanOutput(definition, input)
        : outputMap(definition, 'number')
    }

    case 'gain': {
      const k = numericParam(block.params.k)
      if (k !== 1) {
        return outputMap(definition, 'number')
      }
      const input = inputTypes.get('u')
      if (input === 'unknown') {
        return outputMap(definition, 'unknown')
      }
      return isBooleanLike(input)
        ? booleanOutput(definition, input)
        : outputMap(definition, 'number')
    }

    case 'saturation': {
      const input = inputTypes.get('u')
      if (input === 'unknown') {
        return outputMap(definition, 'unknown')
      }
      const minimum = numericParam(block.params.min)
      const maximum = numericParam(block.params.max)
      return isBooleanLike(input) &&
        minimum !== null &&
        maximum !== null &&
        minimum <= 0 &&
        maximum >= 1
        ? booleanOutput(definition, input)
        : outputMap(definition, 'number')
    }

    case 'sampleHold':
    case 'unitDelay': {
      const input = inputTypes.get('u')
      if (input === 'unknown') {
        return outputMap(definition, 'unknown')
      }
      if (!isBooleanLike(input)) {
        return outputMap(definition, 'number')
      }
      const initial = numericParam(block.params.initial)
      if (initial === null) {
        return outputMap(definition, 'unknown')
      }
      return isZeroOrOne(initial)
        ? booleanOutput(definition, input)
        : outputMap(definition, 'number')
    }

    default:
      return outputMap(definition, 'number')
  }
}

function inferComponentOutputs(
  component: ComponentDefinition,
  components: ComponentDefinition[],
  inputTypes: Map<string, InferredType>,
  stack: Set<string>,
): Map<string, InferredType> {
  const signature = component.inputs
    .map((input) => `${input.id}:${inputTypes.get(input.id) ?? 'unknown'}`)
    .join('|')
  const bySignature = COMPONENT_OUTPUT_CACHE.get(component) ?? new Map()
  const cached = bySignature.get(signature)
  if (cached) {
    return cached
  }

  if (stack.has(component.id)) {
    return new Map(component.outputs.map((output) => [output.id, 'unknown']))
  }

  const nextStack = new Set(stack)
  nextStack.add(component.id)
  const graphTypes = inferGraph(
    component.blocks,
    component.connections,
    components,
    inputTypes,
    nextStack,
  )
  const result = new Map<string, InferredType>()
  for (const output of component.outputs) {
    const alias = component.blocks.find(
      (block) =>
        block.type === COMPONENT_OUTPUT_TYPE && block.params.portId === output.id,
    )
    result.set(output.id, alias ? graphTypes.get(`${alias.id}:y`) ?? 'unknown' : 'unknown')
  }
  bySignature.set(signature, result)
  COMPONENT_OUTPUT_CACHE.set(component, bySignature)
  return result
}

function inferGraph(
  blocks: BlockInstance[],
  connections: Connection[],
  components: ComponentDefinition[],
  graphInputTypes: Map<string, InferredType> | undefined,
  stack: Set<string>,
): Map<string, InferredType> {
  const types = new Map<string, InferredType>()
  const definitions = new Map<string, BlockDefinition | undefined>()
  const incoming = new Map<string, { blockId: string; port: string }>()

  for (const connection of connections) {
    incoming.set(`${connection.to.blockId}:${connection.to.port}`, connection.from)
  }

  for (const block of blocks) {
    const definition = getDefinitionForBlock(block, components)
    definitions.set(block.id, definition)
    for (const port of definition?.outputs ?? []) {
      types.set(`${block.id}:${port.id}`, 'unknown')
    }
  }

  // 信号类型在反馈环里也要收敛，用有限次不动点迭代；正常图一两轮即可稳定。
  const maxIterations = blocks.length + 4
  for (let iteration = 0; iteration < maxIterations; iteration += 1) {
    let changed = false
    for (const block of blocks) {
      const definition = definitions.get(block.id)
      if (!definition) {
        continue
      }
      const inputTypes = new Map<string, InferredType>()
      for (const input of definition.inputs) {
        const source = incoming.get(`${block.id}:${input.id}`)
        inputTypes.set(
          input.id,
          source ? types.get(`${source.blockId}:${source.port}`) ?? 'unknown' : 'unknown',
        )
      }
      const outputs = inferBlockOutputs(
        block,
        definition,
        inputTypes,
        graphInputTypes,
        components,
        stack,
      )
      for (const [portId, type] of outputs) {
        const key = `${block.id}:${portId}`
        const previous = types.get(key) ?? 'unknown'
        const next = joinType(previous, type)
        if (next !== previous) {
          types.set(key, next)
          changed = true
        }
      }
    }
    if (!changed) {
      break
    }
  }

  // 触发角色来自实际连接：接到组件触发端口的输出，在这张图里成为 trigger。
  for (const connection of connections) {
    if (connection.to.port === COMPONENT_TRIGGER_PORT_ID) {
      types.set(`${connection.from.blockId}:${connection.from.port}`, 'trigger')
    }
  }

  return types
}

/**
 * 推导当前画布所有输出端口的信号类型。
 * 返回的 key 形如 `blockId:portId`，值为 number / bool / trigger。
 */
export function inferSignalTypes(
  blocks: BlockInstance[],
  connections: Connection[],
  components: ComponentDefinition[],
): Map<string, SignalType> {
  let byConnections = GRAPH_CACHE.get(blocks)
  if (!byConnections) {
    byConnections = new WeakMap()
    GRAPH_CACHE.set(blocks, byConnections)
  }
  let byComponents = byConnections.get(connections)
  if (!byComponents) {
    byComponents = new WeakMap()
    byConnections.set(connections, byComponents)
  }
  const cached = byComponents.get(components)
  if (cached) {
    return cached
  }

  const inferred = inferGraph(blocks, connections, components, undefined, new Set())
  const result = new Map<string, SignalType>()
  for (const [key, type] of inferred) {
    result.set(key, type === 'unknown' ? 'number' : type)
  }

  byComponents.set(components, result)
  return result
}
