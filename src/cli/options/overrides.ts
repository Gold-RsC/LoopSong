/** 参数层：--set / 事件路径覆盖的 CLI 包装。 */
import type { Project } from '../../schema/project'
import {
  applyOverrideTarget,
  applyOverrides as applySharedOverrides,
  OverrideError,
  parseOverridePath,
  parseOverrideValue as parseSharedOverrideValue,
} from '../../engine/projectOverrides'
import { CliUsageError } from './usage'

export function parseOverrideValue(raw: string): unknown {
  return parseSharedOverrideValue(raw)
}

function wrapOverrideError<T>(run: () => T): T {
  try {
    return run()
  } catch (error) {
    if (error instanceof OverrideError) {
      throw new CliUsageError(error.message)
    }
    throw error
  }
}

/** CLI 包装：将共享覆盖错误转换为用法错误（返回码 2）。 */
export function applyOverrideValue(project: Project, path: string, value: unknown): void {
  wrapOverrideError(() => {
    const target = parseOverridePath(path)
    applyOverrideTarget(project, path, target, value)
  })
}

export function applyOverrides(project: Project, overrides: string[]): void {
  wrapOverrideError(() => applySharedOverrides(project, overrides))
}
