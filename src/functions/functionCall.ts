import type { BlockDefinition, PortDef } from '../blocks/catalog'
import {
  COMPONENT_DONE_PORT_ID,
  COMPONENT_TRIGGER_PORT_ID,
  RESERVED_SYSTEM_PORT_IDS,
} from '../schema/ports'
import type {
  BlockInstance,
  FunctionGetterDefinition,
  FunctionGetterField,
  FunctionMethodDefinition,
  FunctionModuleDefinition,
} from '../schema/project'
import { findBuiltinFunctionModule } from './builtinModules'

export const FUNCTION_CALL_BLOCK_TYPE = 'functionCall'

export interface ResolvedFunctionCall {
  module: FunctionModuleDefinition
  /** 普通 template 方法；getter 调用时为空。 */
  method?: FunctionMethodDefinition
  isGetter: boolean
  getter?: FunctionGetterDefinition
  /** getter 节点实际选中的字段（按 getter 字段定义顺序排列）。 */
  selectedGetterFields: FunctionGetterField[]
}

export function findFunctionModule(
  moduleId: string,
  modules: FunctionModuleDefinition[] = [],
): FunctionModuleDefinition | undefined {
  return modules.find((module) => module.id === moduleId) ?? findBuiltinFunctionModule(moduleId)
}

export function moduleGetter(
  module: FunctionModuleDefinition,
): FunctionGetterDefinition | undefined {
  const getter = module.getter
  if (!getter) {
    return undefined
  }
  return {
    name: getter.name || 'get',
    label: getter.label ?? '读取状态',
    description: getter.description,
    fields: getter.fields ?? [],
  }
}

/** 通用 getter 可声明的字段：data_ready 只能由函数体内 dataReady() 特殊方法读取。 */
export function getterReadableFields(
  getter: FunctionGetterDefinition | undefined,
): FunctionGetterField[] {
  return (getter?.fields ?? []).filter((field) => field.id !== 'data_ready')
}

export function rawSelectedGetterOutputs(block: BlockInstance): string[] | undefined {
  const raw = block.params.outputs
  if (!Array.isArray(raw)) {
    return undefined
  }
  return raw.filter((entry): entry is string => typeof entry === 'string')
}

export function defaultGetterOutputs(module: FunctionModuleDefinition): string[] {
  const first = getterReadableFields(moduleGetter(module))[0]
  return first ? [first.id] : []
}

/** 按 getter 字段定义顺序返回节点选中的字段；params.outputs 缺省时默认选中首个字段。 */
export function selectedGetterFields(
  block: BlockInstance,
  module: FunctionModuleDefinition,
): FunctionGetterField[] {
  const getter = moduleGetter(module)
  if (!getter) {
    return []
  }
  const raw = rawSelectedGetterOutputs(block)
  const requested = raw === undefined ? defaultGetterOutputs(module) : raw
  const wanted = new Set(requested)
  return getterReadableFields(getter).filter((field) => wanted.has(field.id))
}

export function resolveFunctionCall(
  block: BlockInstance,
  modules: FunctionModuleDefinition[] = [],
): ResolvedFunctionCall | undefined {
  const moduleId = typeof block.params.moduleId === 'string' ? block.params.moduleId : ''
  const methodName = typeof block.params.method === 'string' ? block.params.method : ''
  if (!moduleId || !methodName) {
    return undefined
  }
  const module = findFunctionModule(moduleId, modules)
  if (!module) {
    return undefined
  }
  const getter = moduleGetter(module)
  if (getter && methodName === getter.name) {
    return {
      module,
      isGetter: true,
      getter,
      selectedGetterFields: selectedGetterFields(block, module),
    }
  }
  const method = module.methods.find((entry) => entry.name === methodName)
  return method ? { module, method, isGetter: false, selectedGetterFields: [] } : undefined
}

function getterOutputs(resolved: ResolvedFunctionCall): PortDef[] {
  return resolved.selectedGetterFields.map((field) => ({
    id: field.id,
    label: field.label ?? field.id,
    unit: field.unit,
    kind: field.kind ?? 'number',
  }))
}

export function functionCallToBlockDefinition(resolved: ResolvedFunctionCall): BlockDefinition {
  const { module, method, getter, isGetter } = resolved
  const methodLabel = isGetter
    ? (getter?.label ?? getter?.name ?? '读取状态')
    : (method?.label ?? method?.name ?? '')
  const inputs: PortDef[] = isGetter
    ? []
    : (method?.inputs ?? []).map((port) => ({
        id: port.id,
        label: port.label,
        unit: port.unit,
        kind: port.kind,
        optional: port.optional,
      }))
  const outputs: PortDef[] = isGetter
    ? getterOutputs(resolved)
    : (method?.outputs ?? []).map((port) => ({
        id: port.id,
        label: port.label,
        unit: port.unit,
        kind: port.kind,
      }))
  return {
    type: FUNCTION_CALL_BLOCK_TYPE,
    label: `${module.name} · ${methodLabel}`,
    category: 'function',
    description:
      (isGetter ? getter?.description : method?.description) ||
      module.description ||
      (isGetter ? '函数对象特殊 getter：只读返回内部状态快照，不改变实例状态' : '函数对象方法调用'),
    inputs: [
      ...inputs,
      {
        id: COMPONENT_TRIGGER_PORT_ID,
        label: '触发输入',
        unit: '可选',
        optional: true,
        kind: 'trigger',
      },
    ],
    outputs,
    defaultParams: {},
    fields: [],
    isFunction: true,
    isGetter,
  }
}

/** getter 调用节点参数 outputs 的合法性检查结果（供校验与界面使用）。 */
export function validateGetterSelection(
  block: BlockInstance,
  module: FunctionModuleDefinition,
): { ok: true; selected: string[] } | { ok: false; reason: string } {
  const getter = moduleGetter(module)
  if (!getter) {
    return { ok: false, reason: `函数对象「${module.name}」缺少特殊 getter 定义` }
  }
  const raw = block.params.outputs
  if (raw === undefined) {
    return { ok: true, selected: defaultGetterOutputs(module) }
  }
  if (!Array.isArray(raw) || !raw.every((entry) => typeof entry === 'string')) {
    return { ok: false, reason: 'getter 输出字段选择必须是字符串数组' }
  }
  if (raw.includes('data_ready')) {
    return {
      ok: false,
      reason:
        'data_ready 只能由函数体内的 dataReady() 特殊方法读取并清除，不能作为通用 getter 字段',
    }
  }
  const known = new Set(getterReadableFields(getter).map((field) => field.id))
  const unknown = raw.find((entry) => !known.has(entry))
  if (unknown !== undefined) {
    return { ok: false, reason: `getter 字段「${unknown}」不存在` }
  }
  if (new Set(raw).size !== raw.length) {
    return { ok: false, reason: 'getter 输出字段选择存在重复项' }
  }
  return { ok: true, selected: raw }
}

export { COMPONENT_DONE_PORT_ID, COMPONENT_TRIGGER_PORT_ID, RESERVED_SYSTEM_PORT_IDS }
