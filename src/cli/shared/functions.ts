/** 共享层：函数对象目录汇总与列表输出。 */
import { builtinFunctionModules } from '../../functions/builtinModules'
import type { FunctionModuleDefinition, Project } from '../../schema/project'

export interface FunctionCatalogEntry {
  id: string
  name: string
  source: 'builtin' | 'project'
  description: string
  params: FunctionModuleDefinition['params']
  methods: FunctionModuleDefinition['methods']
  getter: FunctionModuleDefinition['getter'] | null
}

function summarizeFunctionModule(
  module: FunctionModuleDefinition,
  source: 'builtin' | 'project',
): FunctionCatalogEntry {
  return {
    id: module.id,
    name: module.name,
    source,
    description: module.description,
    params: module.params,
    methods: module.methods,
    getter: module.getter ?? null,
  }
}

export function buildFunctionCatalog(project?: Project): FunctionCatalogEntry[] {
  const entries = new Map<string, FunctionCatalogEntry>()
  for (const module of builtinFunctionModules) {
    entries.set(module.id, summarizeFunctionModule(module, 'builtin'))
  }
  for (const module of project?.functionModules ?? []) {
    if (module.id.startsWith('builtin.') && entries.has(module.id)) {
      continue
    }
    entries.set(module.id, summarizeFunctionModule(module, 'project'))
  }
  return [...entries.values()]
}

export function printFunctionListHuman(payload: unknown): void {
  const data = payload as { functions: FunctionCatalogEntry[] }
  for (const entry of data.functions) {
    const methods = entry.methods.map((method) => method.name).join(',') || '—'
    console.log(`${entry.id}\t${entry.source}\t${entry.name}\t方法: ${methods}`)
  }
}
