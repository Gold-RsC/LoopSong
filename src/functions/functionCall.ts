import type { BlockDefinition } from '../blocks/catalog'
import { COMPONENT_TRIGGER_PORT_ID } from '../schema/ports'
import type {
  BlockInstance,
  FunctionMethodDefinition,
  FunctionModuleDefinition,
} from '../schema/project'
import { findBuiltinFunctionModule } from './builtinModules'

export const FUNCTION_CALL_BLOCK_TYPE = 'functionCall'

export function findFunctionModule(
  moduleId: string,
  modules: FunctionModuleDefinition[] = [],
): FunctionModuleDefinition | undefined {
  return modules.find((module) => module.id === moduleId) ?? findBuiltinFunctionModule(moduleId)
}

export function resolveFunctionCall(
  block: BlockInstance,
  modules: FunctionModuleDefinition[] = [],
): { module: FunctionModuleDefinition; method: FunctionMethodDefinition } | undefined {
  const moduleId = typeof block.params.moduleId === 'string' ? block.params.moduleId : ''
  const methodName = typeof block.params.method === 'string' ? block.params.method : ''
  if (!moduleId || !methodName) {
    return undefined
  }
  const module = findFunctionModule(moduleId, modules)
  if (!module) {
    return undefined
  }
  const method = module.methods.find((entry) => entry.name === methodName)
  return method ? { module, method } : undefined
}

export function functionCallToBlockDefinition(
  module: FunctionModuleDefinition,
  method: FunctionMethodDefinition,
): BlockDefinition {
  return {
    type: FUNCTION_CALL_BLOCK_TYPE,
    label: `${module.name} · ${method.label ?? method.name}`,
    category: 'function',
    description: method.description || module.description || '函数对象方法调用',
    inputs: [
      ...method.inputs.map((port) => ({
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
    outputs: method.outputs.map((port) => ({
      id: port.id,
      label: port.label,
      unit: port.unit,
      kind: port.kind,
    })),
    defaultParams: {},
    fields: [],
    isFunction: true,
  }
}
