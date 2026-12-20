import type { Project } from '../schema/project'

export class OverrideError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'OverrideError'
  }
}

export type OverrideTarget =
  | { kind: 'blockParam'; blockId: string; param: string }
  | { kind: 'blockInputValue'; blockId: string; port: string }
  | { kind: 'functionInstance'; instanceId: string; moduleId?: string; param: string }
  | { kind: 'componentBlockParam'; componentId: string; blockId: string; param: string }

export function parseOverrideValue(raw: string): unknown {
  const trimmed = raw.trim()
  if (trimmed === '') {
    return ''
  }
  try {
    return JSON.parse(trimmed) as unknown
  } catch {
    return raw
  }
}

function splitLastDot(path: string, label: string): { target: string; field: string } {
  const dot = path.lastIndexOf('.')
  if (dot <= 0 || dot === path.length - 1) {
    throw new OverrideError(`${label} 格式应为 blockId.param：${path}`)
  }
  return { target: path.slice(0, dot), field: path.slice(dot + 1) }
}

export function parseOverridePath(path: string): OverrideTarget {
  const trimmed = path.trim()
  if (trimmed.startsWith('instance:')) {
    const rest = trimmed.slice('instance:'.length)
    const { target: instanceId, field } = splitLastDot(rest, '函数实例覆盖')
    return { kind: 'functionInstance', instanceId, param: field }
  }

  if (trimmed.startsWith('function:')) {
    const rest = trimmed.slice('function:'.length)
    const { target, field } = splitLastDot(rest, '函数实例覆盖')
    const hash = target.lastIndexOf('#')
    if (hash <= 0 || hash === target.length - 1) {
      throw new OverrideError(
        `函数实例覆盖格式应为 function:<moduleId>#<instanceId>.<param>：${trimmed}`,
      )
    }
    return {
      kind: 'functionInstance',
      moduleId: target.slice(0, hash),
      instanceId: target.slice(hash + 1),
      param: field,
    }
  }

  if (trimmed.startsWith('component:')) {
    const rest = trimmed.slice('component:'.length)
    const firstDot = rest.indexOf('.')
    const lastDot = rest.lastIndexOf('.')
    if (firstDot <= 0 || lastDot <= firstDot + 1 || lastDot === rest.length - 1) {
      throw new OverrideError(
        `组件内部块覆盖格式应为 component:<componentId>.<blockId>.<param>：${trimmed}`,
      )
    }
    return {
      kind: 'componentBlockParam',
      componentId: rest.slice(0, firstDot),
      blockId: rest.slice(firstDot + 1, lastDot),
      param: rest.slice(lastDot + 1),
    }
  }

  const marker = '.inputValues.'
  const markerIndex = trimmed.indexOf(marker)
  if (markerIndex > 0 && markerIndex + marker.length < trimmed.length) {
    return {
      kind: 'blockInputValue',
      blockId: trimmed.slice(0, markerIndex),
      port: trimmed.slice(markerIndex + marker.length),
    }
  }

  const { target: blockId, field: param } = splitLastDot(trimmed, '参数覆盖')
  return { kind: 'blockParam', blockId, param }
}

function requireFiniteInputValue(path: string, value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new OverrideError(`输入设定值必须是有限数值：${path}`)
  }
  return value
}

export function applyOverrideTarget(
  project: Project,
  path: string,
  target: OverrideTarget,
  value: unknown,
): void {
  switch (target.kind) {
    case 'blockParam': {
      const block = project.blocks.find((candidate) => candidate.id === target.blockId)
      if (!block) {
        throw new OverrideError(`找不到顶层块 ${target.blockId}`)
      }
      block.params = { ...block.params, [target.param]: value }
      return
    }
    case 'blockInputValue': {
      const block = project.blocks.find((candidate) => candidate.id === target.blockId)
      if (!block) {
        throw new OverrideError(`找不到顶层块 ${target.blockId}`)
      }
      const numeric = requireFiniteInputValue(path, value)
      block.inputValues = { ...(block.inputValues ?? {}), [target.port]: numeric }
      return
    }
    case 'functionInstance': {
      const instances = (project.functionInstances ??= [])
      if (target.moduleId === undefined) {
        const instance = instances.find((candidate) => candidate.id === target.instanceId)
        if (!instance) {
          throw new OverrideError(
            `找不到函数实例 ${target.instanceId}（可用：${
              instances.map((candidate) => candidate.id).join(', ') || '无'
            }）`,
          )
        }
        instance.initArgs = { ...instance.initArgs, [target.param]: value }
        return
      }
      let instance = instances.find((candidate) => candidate.id === target.instanceId)
      if (instance && instance.moduleId !== target.moduleId) {
        throw new OverrideError(
          `函数实例 ${target.instanceId} 属于模块 ${instance.moduleId}，与覆盖指定的模块 ${target.moduleId} 不一致`,
        )
      }
      if (!instance) {
        instance = { id: target.instanceId, moduleId: target.moduleId, initArgs: {} }
        instances.push(instance)
      }
      instance.initArgs = { ...instance.initArgs, [target.param]: value }
      return
    }
    case 'componentBlockParam': {
      const component = project.components.find((candidate) => candidate.id === target.componentId)
      if (!component) {
        throw new OverrideError(`找不到组件 ${target.componentId}`)
      }
      const block = component.blocks.find((candidate) => candidate.id === target.blockId)
      if (!block) {
        throw new OverrideError(`组件 ${target.componentId} 中找不到块 ${target.blockId}`)
      }
      block.params = { ...block.params, [target.param]: value }
      return
    }
  }
}

/**
 * 按路径覆盖工程参数，支持：
 * - `blockId.param=value`：顶层块 / 组件实例参数；
 * - `blockId.inputValues.port=value`：顶层块未连接输入的直接设定值；
 * - `instance:<instanceId>.<param>=value`：已有函数实例的 initArgs；
 * - `function:<moduleId>#<instanceId>.<param>=value`：函数实例 initArgs（不存在时创建）；
 * - `component:<componentId>.<blockId>.<param>=value`：组件定义内部块参数。
 */
export function applyOverrideValue(project: Project, path: string, value: unknown): void {
  const target = parseOverridePath(path)
  applyOverrideTarget(project, path, target, value)
}

export function applyOverrides(project: Project, overrides: string[]): void {
  for (const override of overrides) {
    const equals = override.indexOf('=')
    if (equals <= 0) {
      throw new OverrideError(`--set 格式应为 path=值：${override}`)
    }
    applyOverrideValue(
      project,
      override.slice(0, equals).trim(),
      parseOverrideValue(override.slice(equals + 1)),
    )
  }
}
