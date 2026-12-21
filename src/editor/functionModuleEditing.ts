import { builtinFunctionModules } from '../functions/builtinModules'
import { loadLocalFunctionModules, upsertLocalFunctionModule } from '../functions/moduleLibrary'
import { toSnakeCaseId, uniqueSemanticId } from '../lib/id'
import type { FunctionModuleDefinition } from '../schema/project'
import { useProjectStore } from '../store/projectStore'
import { useUiStore } from '../store/uiStore'
import { useViewStore } from '../store/viewStore'

export interface FunctionModuleSaveResult {
  saved: FunctionModuleDefinition
  synced: number
  createdFromBuiltin: boolean
  updatedExisting: boolean
}

/** 保存函数对象编辑结果（内置对象另存为本地副本），并同步工程内已有调用节点。 */
export function saveFunctionModuleEdits(
  module: FunctionModuleDefinition,
): FunctionModuleSaveResult {
  const builtin = builtinFunctionModules.find((entry) => entry.id === module.id)
  const projectModules = useProjectStore.getState().project.functionModules ?? []
  const existing = builtin
    ? false
    : loadLocalFunctionModules().some((entry) => entry.id === module.id) ||
      projectModules.some((entry) => entry.id === module.id)
  const saved = structuredClone(module)
  if (builtin) {
    const existingIds = new Set([
      ...builtinFunctionModules.map((entry) => entry.id),
      ...loadLocalFunctionModules().map((entry) => entry.id),
      ...projectModules.map((entry) => entry.id),
    ])
    saved.id = uniqueSemanticId(
      toSnakeCaseId(module.id.replace(/^builtin\.module\./, '')) || 'function',
      existingIds,
      'function',
    )
    if (saved.name === builtin.name) {
      saved.name = `${builtin.name}（副本）`
    }
    if ((saved.libraryName ?? '') === builtin.libraryName) {
      saved.libraryName = '本地函数'
    }
    saved.libraryId = 'local'
  }
  upsertLocalFunctionModule(saved)
  const synced = useProjectStore.getState().syncFunctionModule(saved)
  useViewStore.getState().setLibraryGroupExpanded(`function:${saved.libraryId ?? 'local'}`, true)
  useUiStore
    .getState()
    .pushNotice(
      builtin
        ? `已从内置函数对象创建本地副本「${saved.name}」`
        : existing
          ? `已更新函数对象「${saved.name}」${synced > 0 ? `，同步 ${synced} 个调用节点` : ''}`
          : `已添加函数对象「${saved.name}」到${saved.libraryName ?? '本地函数'}`,
      'info',
    )
  return {
    saved,
    synced,
    createdFromBuiltin: Boolean(builtin),
    updatedExisting: Boolean(existing),
  }
}
