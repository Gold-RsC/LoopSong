import { COMPONENT_BLOCK_TYPE } from '../components/definitions'
import {
  assignComponentsToLibrary,
  loadLocalComponents,
  upsertLocalComponent,
} from '../components/library'
import { builtinComponents } from '../components/presets'
import { builtinFunctionModules } from '../functions/builtinModules'
import { FUNCTION_CALL_BLOCK_TYPE } from '../functions/functionCall'
import { loadLocalFunctionModules, upsertLocalFunctionModule } from '../functions/moduleLibrary'
import { createId, toSnakeCaseId, uniqueSemanticId } from '../lib/id'
import type { ComponentDefinition, FunctionModuleDefinition } from '../schema/project'
import { useProjectStore } from '../store/projectStore'
import { useViewStore } from '../store/viewStore'

export interface LibraryImportSource {
  id?: string
  name: string
  components?: ComponentDefinition[]
  functions?: FunctionModuleDefinition[]
}

export interface LibraryImportResult {
  componentLibraryId: string | null
  functionLibraryId: string | null
  components: ComponentDefinition[]
  functions: FunctionModuleDefinition[]
}

/**
 * 导入组件与函数对象到本地库（可同时处理合并导出包）：
 * - 与内置 / 本地 / 工程已有 id 冲突时生成新语义 id；
 * - 同步重映射组件内部嵌套组件与函数调用节点的引用；
 * - 组件与函数对象分别归入以导出包名称命名的新库并自动展开。
 */
export function importLibraryPackage(source: LibraryImportSource): LibraryImportResult {
  const project = useProjectStore.getState().project
  const localComponents = loadLocalComponents()
  const localFunctions = loadLocalFunctionModules()
  const componentsInput = source.components ?? []
  const functionsInput = source.functions ?? []
  const functionIdMap = new Map<string, string>()
  let functionLibraryId: string | null = null
  let functions: FunctionModuleDefinition[] = []

  if (functionsInput.length > 0) {
    const existingIds = new Set([
      ...builtinFunctionModules.map((entry) => entry.id),
      ...localFunctions.map((entry) => entry.id),
      ...(project.functionModules ?? []).map((entry) => entry.id),
    ])
    const seenInput = new Set<string>()
    for (const module of functionsInput) {
      if (seenInput.has(module.id)) {
        continue
      }
      seenInput.add(module.id)
      if (existingIds.has(module.id) || module.id.startsWith('builtin.')) {
        const generated = uniqueSemanticId(
          toSnakeCaseId(
            module.id.startsWith('builtin.')
              ? module.id.replace(/^builtin\.module\./, '')
              : module.id,
          ) || 'function',
          existingIds,
          'function',
        )
        existingIds.add(generated)
        functionIdMap.set(module.id, generated)
      } else {
        existingIds.add(module.id)
      }
    }
    const existingLibraryIds = new Set([
      'builtin-base',
      'builtin-filter',
      'builtin-measure',
      'builtin-power',
      'builtin-control',
      ...localFunctions.map((entry) => entry.libraryId).filter((id): id is string => Boolean(id)),
    ])
    functionLibraryId =
      source.id && !existingLibraryIds.has(source.id) ? source.id : createId('lib')
    functions = functionsInput.map((entry) => {
      const next = structuredClone(entry)
      next.id = functionIdMap.get(next.id) ?? next.id
      next.libraryId = functionLibraryId ?? undefined
      next.libraryName = source.name
      return next
    })
    for (const entry of functions) {
      upsertLocalFunctionModule(entry)
    }
    useViewStore.getState().setLibraryGroupExpanded(`function:${functionLibraryId}`, true)
  }

  let componentLibraryId: string | null = null
  let components: ComponentDefinition[] = []
  if (componentsInput.length > 0) {
    const existingIds = new Set(
      [...builtinComponents, ...localComponents, ...project.components].map(
        (component) => component.id,
      ),
    )
    const componentIdMap = new Map<string, string>()
    const seenInput = new Set<string>()
    for (const component of componentsInput) {
      if (seenInput.has(component.id)) {
        continue
      }
      seenInput.add(component.id)
      if (existingIds.has(component.id)) {
        const generated = uniqueSemanticId(
          toSnakeCaseId(component.id.replace(/^builtin\./, '')) || 'component',
          existingIds,
          'component',
        )
        existingIds.add(generated)
        componentIdMap.set(component.id, generated)
      } else {
        existingIds.add(component.id)
      }
    }
    const existingLibraryIds = new Set([
      ...localComponents
        .map((component) => component.libraryId)
        .filter((id): id is string => Boolean(id)),
      'builtin',
    ])
    componentLibraryId =
      source.id && !existingLibraryIds.has(source.id) && source.id !== 'builtin'
        ? source.id
        : createId('lib')
    components = assignComponentsToLibrary(
      componentsInput.map((component) => {
        const next = structuredClone(component)
        next.id = componentIdMap.get(next.id) ?? next.id
        for (const block of next.blocks) {
          if (block.type === COMPONENT_BLOCK_TYPE && typeof block.params.componentId === 'string') {
            block.params.componentId =
              componentIdMap.get(block.params.componentId) ?? block.params.componentId
          }
          if (
            block.type === FUNCTION_CALL_BLOCK_TYPE &&
            typeof block.params.moduleId === 'string'
          ) {
            block.params.moduleId =
              functionIdMap.get(block.params.moduleId) ?? block.params.moduleId
          }
        }
        return next
      }),
      componentLibraryId,
      source.name,
    )
    for (const component of components) {
      upsertLocalComponent(component)
    }
    useViewStore.getState().setLibraryGroupExpanded(`component:${componentLibraryId}`, true)
  }

  return { componentLibraryId, functionLibraryId, components, functions }
}
