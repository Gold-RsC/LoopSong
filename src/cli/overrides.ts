import type { Project } from '../schema/project'
import { CliUsageError } from './usage'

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

function splitPath(path: string, label: string): { target: string; field: string } {
  const dot = path.lastIndexOf('.')
  if (dot <= 0 || dot === path.length - 1) {
    throw new CliUsageError(`${label} 格式应为 blockId.param：${path}`)
  }
  return { target: path.slice(0, dot), field: path.slice(dot + 1) }
}

/**
 * 按路径覆盖工程参数，支持：
 * - `blockId.param=value`：顶层块 / 组件实例参数；
 * - `blockId.inputValues.port=value`：顶层块未连接输入的直接设定值；
 * - `instance:<instanceId>.<param>=value`：已有函数实例的 initArgs；
 * - `function:<moduleId>#<instanceId>.<param>=value`：函数实例的 initArgs（不存在时创建）；
 * - `component:<componentId>.<blockId>.<param>=value`：组件定义内部块参数。
 */
export function applyOverrideValue(project: Project, path: string, value: unknown): void {
  if (path.startsWith('instance:')) {
    const rest = path.slice('instance:'.length)
    const { target: instanceId, field } = splitPath(rest, '函数实例覆盖')
    const instance = project.functionInstances?.find((candidate) => candidate.id === instanceId)
    if (!instance) {
      throw new CliUsageError(
        `找不到函数实例 ${instanceId}（可用：${
          (project.functionInstances ?? []).map((candidate) => candidate.id).join(', ') || '无'
        }）`,
      )
    }
    instance.initArgs = { ...instance.initArgs, [field]: value }
    return
  }

  if (path.startsWith('function:')) {
    const rest = path.slice('function:'.length)
    const { target, field } = splitPath(rest, '函数实例覆盖')
    const hash = target.lastIndexOf('#')
    if (hash <= 0 || hash === target.length - 1) {
      throw new CliUsageError(
        `函数实例覆盖格式应为 function:<moduleId>#<instanceId>.<param>：${path}`,
      )
    }
    const moduleId = target.slice(0, hash)
    const instanceId = target.slice(hash + 1)
    const instances = (project.functionInstances ??= [])
    let instance = instances.find((candidate) => candidate.id === instanceId)
    if (instance && instance.moduleId !== moduleId) {
      throw new CliUsageError(
        `函数实例 ${instanceId} 属于模块 ${instance.moduleId}，与覆盖指定的模块 ${moduleId} 不一致`,
      )
    }
    if (!instance) {
      instance = { id: instanceId, moduleId, initArgs: {} }
      instances.push(instance)
    }
    instance.initArgs = { ...instance.initArgs, [field]: value }
    return
  }

  if (path.startsWith('component:')) {
    const rest = path.slice('component:'.length)
    const firstDot = rest.indexOf('.')
    const lastDot = rest.lastIndexOf('.')
    if (firstDot <= 0 || lastDot <= firstDot + 1 || lastDot === rest.length - 1) {
      throw new CliUsageError(
        `组件内部块覆盖格式应为 component:<componentId>.<blockId>.<param>：${path}`,
      )
    }
    const componentId = rest.slice(0, firstDot)
    const blockId = rest.slice(firstDot + 1, lastDot)
    const param = rest.slice(lastDot + 1)
    const component = project.components.find((candidate) => candidate.id === componentId)
    if (!component) {
      throw new CliUsageError(`找不到组件 ${componentId}`)
    }
    const block = component.blocks.find((candidate) => candidate.id === blockId)
    if (!block) {
      throw new CliUsageError(`组件 ${componentId} 中找不到块 ${blockId}`)
    }
    block.params = { ...block.params, [param]: value }
    return
  }

  for (const block of project.blocks) {
    const prefix = `${block.id}.inputValues.`
    if (!path.startsWith(prefix)) {
      continue
    }
    const port = path.slice(prefix.length)
    if (!port) {
      throw new CliUsageError(`输入设定值覆盖格式应为 blockId.inputValues.port=值：${path}`)
    }
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      throw new CliUsageError(`输入设定值必须是有限数值：${path}`)
    }
    block.inputValues = { ...(block.inputValues ?? {}), [port]: value }
    return
  }

  const { target: blockId, field: param } = splitPath(path, '--set')
  const block = project.blocks.find((candidate) => candidate.id === blockId)
  if (!block) {
    throw new CliUsageError(`找不到顶层块 ${blockId}`)
  }
  block.params = { ...block.params, [param]: value }
}

export function applyOverrides(project: Project, overrides: string[]): void {
  for (const override of overrides) {
    const equals = override.indexOf('=')
    if (equals <= 0) {
      throw new CliUsageError(`--set 格式应为 blockId.param=值：${override}`)
    }
    applyOverrideValue(
      project,
      override.slice(0, equals).trim(),
      parseOverrideValue(override.slice(equals + 1)),
    )
  }
}
