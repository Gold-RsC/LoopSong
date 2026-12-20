import type { Project } from '../schema/project'

/**
 * 将信号别名（project.signals）解析为运行时信号 `blockId.port`。
 * 别名键不允许包含点号，因此不会与运行时 id 冲突；未匹配时原样返回。
 */
export function resolveSignalSpec(project: Project, spec: string): string {
  const target = project.signals?.[spec]
  return typeof target === 'string' && target.length > 0 ? target : spec
}

export function resolveSignalAlias(
  project: Project,
  spec: string,
): { requested: string; resolved: string; alias?: string } {
  const resolved = resolveSignalSpec(project, spec)
  return resolved === spec
    ? { requested: spec, resolved }
    : { requested: spec, resolved, alias: spec }
}

/** 返回反向映射：运行时光标 -> 别名（若有多个别名取声明顺序第一个）。 */
export function signalAliasByTarget(project: Project): Map<string, string> {
  const result = new Map<string, string>()
  for (const [alias, target] of Object.entries(project.signals ?? {})) {
    if (!result.has(target)) {
      result.set(target, alias)
    }
  }
  return result
}
