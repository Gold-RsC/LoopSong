import type { BlockDefinition, ParamField } from '../blocks/catalog'
import type { BlockInstance, ComponentParam } from '../schema/project'
import { functionDefinitionSchema, type FunctionDefinition } from './types'

export const FUNCTION_BLOCK_TYPE = 'userFunction'
export const FUNCTION_COLOR = '#8f7cff'

function paramToField(param: ComponentParam): ParamField {
  const common = { key: param.id, label: param.label, help: param.help }
  switch (param.kind) {
    case 'boolean':
      return { kind: 'boolean', ...common }
    case 'text':
      return { kind: 'text', ...common }
    case 'json':
      return { kind: 'json', ...common }
    case 'select':
      return { kind: 'select', ...common, options: param.options ?? [] }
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

export function functionDefaultParams(definition: FunctionDefinition): Record<string, unknown> {
  const params: Record<string, unknown> = {
    functionDefinition: structuredClone(definition),
  }
  for (const param of definition.params) {
    if (param.id === 'functionDefinition' || param.id === 'componentId') {
      continue
    }
    params[param.id] = structuredClone(param.defaultValue)
  }
  return params
}

export function functionToBlockDefinition(definition: FunctionDefinition): BlockDefinition {
  return {
    type: FUNCTION_BLOCK_TYPE,
    label: definition.name,
    category: 'function',
    description: definition.description || '用户函数',
    inputs: definition.inputs.map((port) => ({
      id: port.id,
      label: port.label,
      unit: port.unit,
      kind: port.kind,
    })),
    outputs: definition.outputs.map((port) => ({
      id: port.id,
      label: port.label,
      unit: port.unit,
      kind: port.kind,
    })),
    defaultTrigger: { period: 1, offset: 0, priority: 0 },
    defaultParams: functionDefaultParams(definition),
    fields: definition.params.map(paramToField),
    continuous: true,
    hideTrigger: true,
    isFunction: true,
    nodeFields: definition.params.slice(0, 4).map((param) => param.id),
  }
}

const definitionCache = new WeakMap<object, FunctionDefinition | null>()

export function getFunctionDefinitionFromBlock(
  block: BlockInstance,
): FunctionDefinition | undefined {
  const raw = block.params.functionDefinition
  if (typeof raw !== 'object' || raw === null) {
    return undefined
  }
  const cached = definitionCache.get(raw)
  if (cached !== undefined) {
    return cached ?? undefined
  }
  const parsed = functionDefinitionSchema.safeParse(raw)
  const definition = parsed.success ? parsed.data : null
  definitionCache.set(raw, definition)
  return definition ?? undefined
}
