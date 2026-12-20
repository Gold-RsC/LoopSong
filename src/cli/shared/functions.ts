/** 共享层：函数对象目录汇总、单模块详情与列表输出。 */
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

export interface FunctionDetail extends FunctionCatalogEntry {
  code: string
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

function collectFunctionModules(
  project?: Project,
): Map<string, { module: FunctionModuleDefinition; source: 'builtin' | 'project' }> {
  const entries = new Map<
    string,
    { module: FunctionModuleDefinition; source: 'builtin' | 'project' }
  >()
  for (const module of builtinFunctionModules) {
    entries.set(module.id, { module, source: 'builtin' })
  }
  for (const module of project?.functionModules ?? []) {
    if (module.id.startsWith('builtin.') && entries.has(module.id)) {
      continue
    }
    entries.set(module.id, { module, source: 'project' })
  }
  return entries
}

export function buildFunctionCatalog(project?: Project): FunctionCatalogEntry[] {
  return [...collectFunctionModules(project).values()].map(({ module, source }) =>
    summarizeFunctionModule(module, source),
  )
}

export function buildFunctionDetail(
  project: Project | undefined,
  moduleId: string,
): FunctionDetail | null {
  const entry = collectFunctionModules(project).get(moduleId)
  if (!entry) {
    return null
  }
  return {
    ...summarizeFunctionModule(entry.module, entry.source),
    code: entry.module.source,
  }
}

export function printFunctionListHuman(payload: unknown): void {
  const data = payload as { functions: FunctionCatalogEntry[] }
  for (const entry of data.functions) {
    const methods = entry.methods.map((method) => method.name).join(',') || '—'
    console.log(`${entry.id}\t${entry.source}\t${entry.name}\t方法: ${methods}`)
  }
}
