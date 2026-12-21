import { collectComponentDependencies } from '../components/definitions'
import { loadLocalComponents } from '../components/library'
import { builtinComponents } from '../components/presets'
import { builtinFunctionModules } from '../functions/builtinModules'
import { FUNCTION_CALL_BLOCK_TYPE } from '../functions/functionCall'
import { loadLocalFunctionModules } from '../functions/moduleLibrary'
import { buildLibraryBundle, type LibraryBundle } from '../schema/libraryBundle'
import type { ComponentDefinition, FunctionModuleDefinition, Project } from '../schema/project'

export type LibraryEntrySource = 'builtin' | 'project' | 'local'

export interface ExportableComponent {
  component: ComponentDefinition
  source: LibraryEntrySource
  groupName: string
}

export interface ExportableFunctionModule {
  module: FunctionModuleDefinition
  source: LibraryEntrySource
  groupName: string
}

export function librarySourceLabel(source: LibraryEntrySource): string {
  switch (source) {
    case 'builtin':
      return '内置库'
    case 'project':
      return '工程库'
    default:
      return '本地库'
  }
}

export function collectExportableComponents(project: Project): ExportableComponent[] {
  const entries = new Map<string, ExportableComponent>()
  const builtinIds = new Set(builtinComponents.map((component) => component.id))
  for (const component of builtinComponents) {
    entries.set(component.id, {
      component,
      source: 'builtin',
      groupName: component.libraryName ?? '内置组件',
    })
  }
  for (const component of loadLocalComponents()) {
    if (builtinIds.has(component.id) || component.id.startsWith('builtin.')) {
      continue
    }
    entries.set(component.id, {
      component,
      source: 'local',
      groupName: component.libraryName ?? '本地组件',
    })
  }
  for (const component of project.components) {
    if (component.id.startsWith('__inline.')) {
      continue
    }
    const builtin = builtinIds.has(component.id) || component.id.startsWith('builtin.')
    entries.set(component.id, {
      component,
      source: builtin ? 'builtin' : 'project',
      groupName: component.libraryName ?? (builtin ? '内置组件' : '工程组件'),
    })
  }
  return [...entries.values()]
}

export function collectExportableFunctions(project: Project): ExportableFunctionModule[] {
  const entries = new Map<string, ExportableFunctionModule>()
  const builtinIds = new Set(builtinFunctionModules.map((entry) => entry.id))
  for (const module of builtinFunctionModules) {
    entries.set(module.id, {
      module,
      source: 'builtin',
      groupName: module.libraryName ?? '内置函数',
    })
  }
  for (const module of loadLocalFunctionModules()) {
    if (builtinIds.has(module.id) || module.id.startsWith('builtin.')) {
      continue
    }
    entries.set(module.id, {
      module,
      source: 'local',
      groupName: module.libraryName ?? '本地函数',
    })
  }
  for (const module of project.functionModules ?? []) {
    if (builtinIds.has(module.id) || module.id.startsWith('builtin.')) {
      continue
    }
    entries.set(module.id, {
      module,
      source: 'project',
      groupName: module.libraryName ?? '工程函数',
    })
  }
  return [...entries.values()]
}

/**
 * 根据用户勾选生成导出包：
 * - 选中的组件自动递归包含嵌套依赖的组件；
 * - 选中的组件内部引用的函数对象也自动包含。
 */
export function buildExportBundle(
  project: Project,
  name: string,
  componentIds: Iterable<string>,
  functionIds: Iterable<string>,
): LibraryBundle {
  const componentsCatalog = collectExportableComponents(project)
  const allComponents = componentsCatalog.map((entry) => entry.component)
  const componentById = new Map(
    componentsCatalog.map((entry) => [entry.component.id, entry.component]),
  )
  const includedComponents = new Map<string, ComponentDefinition>()
  for (const id of componentIds) {
    const component = componentById.get(id)
    if (!component) {
      continue
    }
    for (const dependency of collectComponentDependencies(component, allComponents)) {
      includedComponents.set(dependency.id, dependency)
    }
  }

  const functionsCatalog = collectExportableFunctions(project)
  const functionById = new Map(functionsCatalog.map((entry) => [entry.module.id, entry.module]))
  const includedFunctions = new Map<string, FunctionModuleDefinition>()
  for (const id of functionIds) {
    const module = functionById.get(id)
    if (module) {
      includedFunctions.set(module.id, module)
    }
  }
  for (const component of includedComponents.values()) {
    for (const block of component.blocks) {
      if (block.type === FUNCTION_CALL_BLOCK_TYPE && typeof block.params.moduleId === 'string') {
        const module = functionById.get(block.params.moduleId)
        if (module) {
          includedFunctions.set(module.id, module)
        }
      }
    }
  }

  return buildLibraryBundle({
    name: name.trim() || '导出库',
    components: [...includedComponents.values()],
    functions: [...includedFunctions.values()],
  })
}
