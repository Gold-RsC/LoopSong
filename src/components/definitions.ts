import {
  getBlockDefinition,
  PROBE_BLOCK_TYPE,
  type BlockDefinition,
  type ParamField,
  type PortDef,
} from '../blocks/catalog'
import {
  FUNCTION_CALL_BLOCK_TYPE,
  functionCallToBlockDefinition,
  resolveFunctionCall,
} from '../functions/functionCall'
import {
  FUNCTION_BLOCK_TYPE,
  functionToBlockDefinition,
  getFunctionDefinitionFromBlock,
} from '../functions/definitions'
import { COMPONENT_DONE_PORT_ID, COMPONENT_TRIGGER_PORT_ID } from '../schema/ports'
import type {
  BlockInstance,
  ComponentDefinition,
  ComponentParam,
  FunctionModuleDefinition,
} from '../schema/project'

export const COMPONENT_BLOCK_TYPE = 'component'
export const COMPONENT_INPUT_TYPE = 'componentInput'
export const COMPONENT_OUTPUT_TYPE = 'componentOutput'
export const COMPONENT_PARAM_TYPE = 'componentParam'
export { COMPONENT_DONE_PORT_ID, COMPONENT_TRIGGER_PORT_ID } from '../schema/ports'

/** 组件内部的输入 / 输出接口本质上是变量，使用与「变量」元件一致的颜色。 */
export function isComponentInterfaceType(type: string): boolean {
  return type === COMPONENT_INPUT_TYPE || type === COMPONENT_OUTPUT_TYPE
}

export interface ParamBinding {
  $param: string
}

export function isParamBinding(value: unknown): value is ParamBinding {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    typeof (value as { $param?: unknown }).$param === 'string'
  )
}

export function isComponentBlock(block: BlockInstance): boolean {
  return block.type === COMPONENT_BLOCK_TYPE
}

export function findComponentDefinition(
  components: ComponentDefinition[],
  id: string | undefined,
): ComponentDefinition | undefined {
  if (!id) {
    return undefined
  }
  return components.find((component) => component.id === id)
}

export function componentParamToField(param: ComponentParam): ParamField {
  const common = { key: param.id, label: param.label, help: param.help }
  switch (param.kind) {
    case 'boolean':
      return { kind: 'boolean', ...common }
    case 'text':
      return { kind: 'text', ...common }
    case 'json':
      return { kind: 'json', ...common }
    case 'select':
      return {
        kind: 'select',
        ...common,
        options: param.options ?? [],
      }
    case 'number':
    default:
      return {
        kind: 'number',
        ...common,
        unit: param.unit,
        min: param.min,
        max: param.max,
        step: param.step,
      }
  }
}

export function componentDefaultParams(component: ComponentDefinition): Record<string, unknown> {
  const params: Record<string, unknown> = { componentId: component.id }
  for (const param of component.params) {
    params[param.id] = structuredClone(param.defaultValue)
  }
  return params
}

export function componentToBlockDefinition(component: ComponentDefinition): BlockDefinition {
  return {
    type: COMPONENT_BLOCK_TYPE,
    label: component.name,
    category: 'component',
    description: component.description || '用户自定义组件',
    inputs: [
      ...component.inputs.map((port) => ({
        id: port.id,
        label: port.label,
        unit: port.unit,
        kind: port.kind,
        optional: port.optional,
      })),
      {
        id: COMPONENT_TRIGGER_PORT_ID,
        label: '触发',
        unit: '可选',
        optional: true,
        kind: 'trigger',
      },
    ],
    outputs: component.outputs.map((port) => ({
      id: port.id,
      label: port.label,
      unit: port.unit,
      kind: port.kind,
    })),
    defaultParams: componentDefaultParams(component),
    fields: component.params.map(componentParamToField),
    isComponent: true,
    nodeFields: component.params.slice(0, 4).map((param) => param.id),
  }
}

const triggerPortWrapped = new WeakMap<
  BlockDefinition,
  { withoutDone: BlockDefinition; withDone: BlockDefinition }
>()

function isExecutableDefinition(definition: BlockDefinition): boolean {
  return !(
    definition.type === COMPONENT_INPUT_TYPE ||
    definition.type === COMPONENT_OUTPUT_TYPE ||
    definition.type === COMPONENT_PARAM_TYPE ||
    definition.type === 'scope' ||
    definition.type === PROBE_BLOCK_TYPE
  )
}

const TRIGGER_INPUT_PORT: PortDef = {
  id: COMPONENT_TRIGGER_PORT_ID,
  label: '触发',
  unit: '可选',
  optional: true,
  kind: 'trigger',
}

const DONE_OUTPUT_PORT: PortDef = {
  id: COMPONENT_DONE_PORT_ID,
  label: '完成',
  unit: '可选',
  kind: 'trigger',
}

/**
 * 给可执行元件追加统一的系统端口：
 * - `__trigger` 输入始终存在（用于接入触发作用域）；
 * - `__done` 输出只在节点已接入 `__trigger` 时存在（includeDone），
 *   本 tick 实际执行时为触发高电平，冻结时无效（0）。
 */
function withSystemPorts(definition: BlockDefinition, includeDone: boolean): BlockDefinition {
  if (!isExecutableDefinition(definition)) {
    return definition
  }
  let cached = triggerPortWrapped.get(definition)
  if (!cached) {
    const baseInputs = definition.inputs.some((port) => port.id === COMPONENT_TRIGGER_PORT_ID)
      ? definition.inputs
      : [...definition.inputs, TRIGGER_INPUT_PORT]
    const baseOutputs = definition.outputs.filter((port) => port.id !== COMPONENT_DONE_PORT_ID)
    const withoutDone: BlockDefinition =
      baseInputs === definition.inputs && baseOutputs === definition.outputs
        ? definition
        : { ...definition, inputs: baseInputs, outputs: baseOutputs }
    const withDone: BlockDefinition = {
      ...withoutDone,
      outputs: [
        ...withoutDone.outputs,
        ...(withoutDone.outputs.some((port) => port.id === COMPONENT_DONE_PORT_ID)
          ? []
          : [DONE_OUTPUT_PORT]),
      ],
    }
    cached = { withoutDone, withDone }
    triggerPortWrapped.set(definition, cached)
  }
  return includeDone ? cached.withDone : cached.withoutDone
}

export interface BlockDefinitionOptions {
  /** 节点已接入 `__trigger`：追加系统输出 `__done`。 */
  includeDone?: boolean
}

export function getDefinitionForBlock(
  block: BlockInstance,
  components: ComponentDefinition[],
  functionModules: FunctionModuleDefinition[] = [],
  options: BlockDefinitionOptions = {},
): BlockDefinition | undefined {
  const includeDone = options.includeDone ?? false
  if (block.type === FUNCTION_BLOCK_TYPE) {
    const definition = getFunctionDefinitionFromBlock(block)
    return definition
      ? withSystemPorts(functionToBlockDefinition(definition), includeDone)
      : undefined
  }
  if (block.type === COMPONENT_BLOCK_TYPE) {
    const component = findComponentDefinition(
      components,
      typeof block.params.componentId === 'string' ? block.params.componentId : undefined,
    )
    return component
      ? withSystemPorts(componentToBlockDefinition(component), includeDone)
      : undefined
  }
  if (block.type === FUNCTION_CALL_BLOCK_TYPE) {
    const resolved = resolveFunctionCall(block, functionModules)
    return resolved
      ? withSystemPorts(functionCallToBlockDefinition(resolved), includeDone)
      : undefined
  }
  const definition = getBlockDefinition(block.type)
  return definition ? withSystemPorts(definition, includeDone) : undefined
}

export function getResolvedComponentParams(
  block: BlockInstance,
  component: ComponentDefinition,
  parentParams?: Record<string, unknown>,
): Record<string, unknown> {
  const resolved: Record<string, unknown> = {}
  for (const param of component.params) {
    const raw = Object.prototype.hasOwnProperty.call(block.params, param.id)
      ? block.params[param.id]
      : param.defaultValue
    resolved[param.id] =
      parentParams && isParamBinding(raw) ? parentParams[raw.$param] : structuredClone(raw)
  }
  return resolved
}

export function resolveBindings(
  params: Record<string, unknown>,
  context: Record<string, unknown> | undefined,
): Record<string, unknown> {
  if (!context) {
    return params
  }
  const resolved: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(params)) {
    resolved[key] = isParamBinding(value) ? context[value.$param] : value
  }
  return resolved
}

/** 收集组件定义依赖的其他组件，导出时一并打包。 */
export function collectComponentDependencies(
  component: ComponentDefinition,
  all: ComponentDefinition[],
): ComponentDefinition[] {
  const result: ComponentDefinition[] = []
  const visited = new Set<string>()
  const visit = (current: ComponentDefinition): void => {
    if (visited.has(current.id)) {
      return
    }
    visited.add(current.id)
    result.push(current)
    for (const block of current.blocks) {
      if (block.type !== COMPONENT_BLOCK_TYPE) {
        continue
      }
      const id = typeof block.params.componentId === 'string' ? block.params.componentId : ''
      const dependency = all.find((candidate) => candidate.id === id)
      if (dependency) {
        visit(dependency)
      }
    }
  }
  visit(component)
  return result
}
