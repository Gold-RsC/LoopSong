import { isForcedConstexprType, PROBE_BLOCK_TYPE, type BlockDefinition } from '../blocks/catalog'
import {
  COMPONENT_BLOCK_TYPE,
  COMPONENT_INPUT_TYPE,
  COMPONENT_OUTPUT_TYPE,
  COMPONENT_PARAM_TYPE,
  COMPONENT_TRIGGER_PORT_ID,
  getDefinitionForBlock,
} from '../components/definitions'
import { FUNCTION_CALL_BLOCK_TYPE } from '../functions/functionCall'
import type { BlockInstance, ComponentDefinition, Connection } from '../schema/project'

/** 由组件结构自动维护的块，不允许手动标记 constexpr。 */
const META_TYPES = new Set([COMPONENT_INPUT_TYPE, COMPONENT_OUTPUT_TYPE, COMPONENT_PARAM_TYPE])

/** 输出本身就是静态值的块；即使不标记，也可作为其他 constexpr 的常数输入。 */
const INTRINSIC_CONSTANT_TYPES = new Set(['constant', COMPONENT_PARAM_TYPE])

export interface ConstexprMarkCheck {
  ok: boolean
  reason?: string
  /** 常量源等由结构强制启用，界面只读。 */
  forced?: boolean
}

export interface ConstantAnalysisOptions {
  /**
   * 组件内部图：外部输入在定义阶段未知，把输入接口视作常数占位，
   * 这样内部块可以先被标记；真正的常数性在组件实例展开后复核。
   */
  abstractComponentInputs?: boolean
  /** 判断某个块能否标记时，忽略它自己的标记，避免自反馈把它“证明”成常数。 */
  ignoreMarkOf?: string
}

function definitionOf(
  block: BlockInstance,
  components: ComponentDefinition[],
): BlockDefinition | undefined {
  return getDefinitionForBlock(block, components)
}

function signalInputs(definition: BlockDefinition): BlockDefinition['inputs'] {
  return definition.inputs.filter((port) => port.id !== COMPONENT_TRIGGER_PORT_ID)
}

function allInputsConstant(
  blockId: string,
  definition: BlockDefinition,
  incoming: Map<string, string>,
  constant: Set<string>,
): boolean {
  for (const port of signalInputs(definition)) {
    const source = incoming.get(`${blockId}:${port.id}`)
    if (source && !constant.has(source)) {
      return false
    }
  }
  return true
}

function hasTriggerConnection(blockId: string, connections: Connection[]): boolean {
  return connections.some(
    (connection) =>
      connection.to.blockId === blockId && connection.to.port === COMPONENT_TRIGGER_PORT_ID,
  )
}

function nestedComponent(
  block: BlockInstance,
  components: ComponentDefinition[],
): ComponentDefinition | undefined {
  const id = typeof block.params.componentId === 'string' ? block.params.componentId : ''
  return components.find((component) => component.id === id)
}

/**
 * 组件内部的“可折叠”条件：所有内部元件、嵌套组件与函数都已标记，
 * 接口块和参数源由组件结构管理，静态常数源无需标记。
 */
export function componentInternalsMarked(
  component: ComponentDefinition,
  components: ComponentDefinition[],
  stack: Set<string> = new Set(),
): boolean {
  if (stack.has(component.id)) {
    return false
  }
  const nextStack = new Set(stack)
  nextStack.add(component.id)
  for (const block of component.blocks) {
    if (block.type === COMPONENT_INPUT_TYPE || block.type === COMPONENT_OUTPUT_TYPE) {
      continue
    }
    if (block.type === 'constant' || block.type === COMPONENT_PARAM_TYPE) {
      continue
    }
    if (block.type === COMPONENT_BLOCK_TYPE) {
      if (block.constexpr !== true) {
        return false
      }
      const child = nestedComponent(block, components)
      if (!child || !componentInternalsMarked(child, components, nextStack)) {
        return false
      }
      continue
    }
    if (block.constexpr !== true) {
      return false
    }
  }
  return true
}

/**
 * 计算图中哪些块的输出是常数。
 *
 * 常数来源只有两类：
 * - 参数固定的常量源（常量块、组件参数源）；
 * - 已标记 constexpr 且所有输入均为常数的块。
 *
 * 组件输入接口在组件定义图里按“抽象常数”处理；展开后的实际图中，
 * 它必须由外部常数信号驱动。
 */
export function analyzeConstantBlocks(
  blocks: BlockInstance[],
  connections: Connection[],
  components: ComponentDefinition[],
  options: ConstantAnalysisOptions = {},
): Set<string> {
  const incoming = new Map<string, string>()
  for (const connection of connections) {
    incoming.set(`${connection.to.blockId}:${connection.to.port}`, connection.from.blockId)
  }
  const definitions = new Map<string, BlockDefinition>()
  const constant = new Set<string>()

  for (const block of blocks) {
    const definition = definitionOf(block, components)
    if (!definition) {
      continue
    }
    definitions.set(block.id, definition)
    if (INTRINSIC_CONSTANT_TYPES.has(block.type)) {
      constant.add(block.id)
    } else if (block.type === COMPONENT_INPUT_TYPE && options.abstractComponentInputs !== false) {
      constant.add(block.id)
    }
  }

  const maxIterations = blocks.length + 2
  for (let iteration = 0; iteration < maxIterations; iteration += 1) {
    let changed = false
    for (const block of blocks) {
      if (constant.has(block.id)) {
        continue
      }
      const definition = definitions.get(block.id)
      if (!definition) {
        continue
      }
      if (block.id === options.ignoreMarkOf) {
        continue
      }
      let next = false
      if (block.type === COMPONENT_INPUT_TYPE) {
        next = allInputsConstant(block.id, definition, incoming, constant)
      } else if (block.type === COMPONENT_OUTPUT_TYPE) {
        next = allInputsConstant(block.id, definition, incoming, constant)
      } else if (block.type === COMPONENT_BLOCK_TYPE) {
        const component = nestedComponent(block, components)
        next =
          block.constexpr === true &&
          component !== undefined &&
          componentInternalsMarked(component, components) &&
          !hasTriggerConnection(block.id, connections) &&
          allInputsConstant(block.id, definition, incoming, constant)
      } else if (block.constexpr === true) {
        next = allInputsConstant(block.id, definition, incoming, constant)
      }
      if (next) {
        constant.add(block.id)
        changed = true
      }
    }
    if (!changed) {
      break
    }
  }

  return constant
}

/** 属性面板用：判断当前块能否标记为 constexpr，并给出不能标记的具体原因。 */
export function checkConstexprMark(
  blockId: string,
  blocks: BlockInstance[],
  connections: Connection[],
  components: ComponentDefinition[],
): ConstexprMarkCheck {
  const block = blocks.find((candidate) => candidate.id === blockId)
  if (!block) {
    return { ok: false, reason: '元件不存在' }
  }
  if (META_TYPES.has(block.type)) {
    return { ok: false, reason: '组件接口与参数源由组件结构自动管理' }
  }
  if (hasTriggerConnection(block.id, connections)) {
    return {
      ok: false,
      reason:
        block.type === COMPONENT_BLOCK_TYPE
          ? '组件已由触发输入门控，不能折叠为常量表达式'
          : '元件已接入触发输入，按触发作用域执行，不能折叠为常量表达式',
    }
  }
  if (isForcedConstexprType(block.type)) {
    return { ok: true, forced: true }
  }
  if (block.type === FUNCTION_CALL_BLOCK_TYPE) {
    return { ok: false, reason: '函数对象方法由触发驱动并可能修改实例状态，不能折叠为常量表达式' }
  }
  if (block.type === PROBE_BLOCK_TYPE) {
    return { ok: false, reason: '数显笔仅用于测量显示，不能折叠为常量表达式' }
  }
  const definition = definitionOf(block, components)
  if (!definition) {
    return { ok: false, reason: '元件定义不存在' }
  }

  if (block.type === COMPONENT_BLOCK_TYPE) {
    const component = nestedComponent(block, components)
    if (!component) {
      return { ok: false, reason: '引用的组件定义不存在' }
    }
    if (!componentInternalsMarked(component, components)) {
      return {
        ok: false,
        reason: '内部仍有未标记 constexpr 的元件、组件或函数',
      }
    }
  }

  const constant = analyzeConstantBlocks(blocks, connections, components, {
    ignoreMarkOf: block.id,
  })
  const incoming = new Map<string, string>()
  for (const connection of connections) {
    incoming.set(`${connection.to.blockId}:${connection.to.port}`, connection.from.blockId)
  }
  const dynamicPorts = signalInputs(definition)
    .filter((port) => {
      const source = incoming.get(`${block.id}:${port.id}`)
      return source !== undefined && !constant.has(source)
    })
    .map((port) => port.label)

  if (dynamicPorts.length > 0) {
    return {
      ok: false,
      reason: `输入 ${dynamicPorts.join(' / ')} 来自非常数信号`,
    }
  }
  return { ok: true }
}
