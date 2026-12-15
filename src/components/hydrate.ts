import { migrateLegacyInputParams } from '../blocks/catalog'
import { builtinComponents } from './presets'
import { COMPONENT_BLOCK_TYPE } from './definitions'
import { FUNCTION_BLOCK_TYPE, functionDefaultParams } from '../functions/definitions'
import { builtinFunctions } from '../functions/presets'
import { FUNCTION_CALL_BLOCK_TYPE } from '../functions/functionCall'
import { findBuiltinFunctionModule } from '../functions/builtinModules'
import { functionDefinitionSchema } from '../functions/types'
import type {
  BlockInstance,
  ComponentDefinition,
  FunctionModuleDefinition,
  Project,
} from '../schema/project'

const builtinById = new Map(builtinComponents.map((component) => [component.id, component]))

function componentIdOf(block: BlockInstance): string | undefined {
  if (block.type !== COMPONENT_BLOCK_TYPE) {
    return undefined
  }
  return typeof block.params.componentId === 'string' ? block.params.componentId : undefined
}

function hasFunctionDefinition(block: BlockInstance): boolean {
  return functionDefinitionSchema.safeParse(block.params.functionDefinition).success
}

function hydrateFunctionBlock(block: BlockInstance): void {
  if (block.type !== FUNCTION_BLOCK_TYPE || hasFunctionDefinition(block)) {
    return
  }
  const functionId = block.params.functionId
  if (typeof functionId !== 'string') {
    return
  }
  const definition = builtinFunctions.find((candidate) => candidate.id === functionId)
  if (!definition) {
    return
  }
  const params: Record<string, unknown> = {
    ...functionDefaultParams(definition),
    ...block.params,
    functionDefinition: structuredClone(definition),
  }
  delete params.functionId
  block.params = params
}

/**
 * 导入工程时解析内置引用：
 * - 组件实例只需写 params.componentId，缺失的内置组件定义（含嵌套依赖）自动补入；
 * - 函数实例可写 params.functionId，自动展开为完整 functionDefinition 与参数默认值。
 *
 * 内置定义以代码中的版本为准；工程内已有同名 builtin.* 定义会被替换，
 * 避免旧副本与当前内置实现不一致。自定义组件保持原样。
 */
export function hydrateBuiltinProject(project: Project): Project {
  const output = structuredClone(project)
  const components = output.components
  const hydratedComponents = new Set<string>()
  const functionModules: FunctionModuleDefinition[] = output.functionModules ?? []
  output.functionModules = functionModules
  const hydratedModules = new Set<string>()

  const ensureBuiltinFunctionModule = (moduleId: string): void => {
    if (hydratedModules.has(moduleId) || !moduleId.startsWith('builtin.')) {
      return
    }
    const builtin = findBuiltinFunctionModule(moduleId)
    if (!builtin) {
      return
    }
    hydratedModules.add(moduleId)
    const canonical = structuredClone(builtin)
    const index = functionModules.findIndex((module) => module.id === moduleId)
    if (index >= 0) {
      functionModules[index] = canonical
    } else {
      functionModules.push(canonical)
    }
  }

  const ensureBuiltinComponent = (id: string): void => {
    if (hydratedComponents.has(id)) {
      return
    }
    const builtin = builtinById.get(id)
    if (!builtin) {
      return
    }
    hydratedComponents.add(id)
    const canonical = structuredClone(builtin)
    const index = components.findIndex((component) => component.id === id)
    if (index >= 0) {
      components[index] = canonical
    } else {
      components.push(canonical)
    }
    for (const block of canonical.blocks) {
      const nestedId = componentIdOf(block)
      if (nestedId) {
        ensureBuiltinComponent(nestedId)
      }
    }
  }

  const hydrateBlocks = (blocks: BlockInstance[]): void => {
    for (const block of blocks) {
      const componentId = componentIdOf(block)
      if (componentId) {
        ensureBuiltinComponent(componentId)
      }
      hydrateFunctionBlock(block)
      if (block.type === FUNCTION_CALL_BLOCK_TYPE && typeof block.params.moduleId === 'string') {
        ensureBuiltinFunctionModule(block.params.moduleId)
      }
      migrateLegacyInputParams(block)
    }
  }

  hydrateBlocks(output.blocks)
  // 补入的内置组件可能继续带嵌套组件或函数块，循环到不再新增为止。
  for (let index = 0; index < components.length; index += 1) {
    hydrateBlocks((components[index] as ComponentDefinition).blocks)
  }

  return output
}
