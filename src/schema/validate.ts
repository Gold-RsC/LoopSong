import { getBlockDefinition, resolveParams, type ParamField } from '../blocks/catalog'
import type { BlockInstance, Project } from './project'

export type IssueSeverity = 'error' | 'warning'

export interface ValidationIssue {
  severity: IssueSeverity
  message: string
  blockId?: string
  connectionId?: string
}

function finite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function validateNumberField(
  field: Extract<ParamField, { kind: 'number' }>,
  value: unknown,
  issues: ValidationIssue[],
  block: BlockInstance,
): void {
  if (!finite(value)) {
    issues.push({
      severity: 'error',
      message: `「${block.name}」参数 ${field.label} 必须是有限数值`,
      blockId: block.id,
    })
    return
  }
  if (field.min !== undefined && value < field.min) {
    issues.push({
      severity: 'error',
      message: `「${block.name}」参数 ${field.label} 不能小于 ${field.min}`,
      blockId: block.id,
    })
  }
  if (field.max !== undefined && value > field.max) {
    issues.push({
      severity: 'error',
      message: `「${block.name}」参数 ${field.label} 不能大于 ${field.max}`,
      blockId: block.id,
    })
  }
}

function validateStateSpace(
  block: BlockInstance,
  params: Record<string, unknown>,
  issues: ValidationIssue[],
): void {
  const a = params.a
  const b = params.b
  const c = params.c
  const d = params.d

  const isMatrix = (value: unknown): value is number[][] =>
    Array.isArray(value) &&
    value.length > 0 &&
    value.every((row) => Array.isArray(row) && row.length > 0 && row.every(finite))

  if (!isMatrix(a)) {
    issues.push({
      severity: 'error',
      message: `「${block.name}」矩阵 A 必须是二维数值数组`,
      blockId: block.id,
    })
    return
  }

  const n = a.length
  if (a.some((row) => row.length !== n)) {
    issues.push({
      severity: 'error',
      message: `「${block.name}」矩阵 A 必须是 n×n 方阵`,
      blockId: block.id,
    })
    return
  }

  const isVectorLength = (value: unknown): value is number[] =>
    Array.isArray(value) && value.length === n && value.every(finite)

  if (!isVectorLength(b)) {
    issues.push({
      severity: 'error',
      message: `「${block.name}」向量 B 长度必须为 ${n}`,
      blockId: block.id,
    })
  }
  if (!isVectorLength(c)) {
    issues.push({
      severity: 'error',
      message: `「${block.name}」向量 C 长度必须为 ${n}`,
      blockId: block.id,
    })
  }
  if (!finite(d)) {
    issues.push({
      severity: 'error',
      message: `「${block.name}」直通项 D 必须是有限数值`,
      blockId: block.id,
    })
  }
}

export function validateProject(project: Project): ValidationIssue[] {
  const issues: ValidationIssue[] = []

  if (!Number.isInteger(project.global.tickRate) || project.global.tickRate < 1) {
    issues.push({ severity: 'error', message: '全局 tickRate 必须是正整数' })
  }

  const blockIds = new Set<string>()
  const connectionIds = new Set<string>()
  const variableNames = new Map<string, string>()
  const targetPorts = new Map<string, string>()

  const blocksById = new Map<string, BlockInstance>()

  for (const block of project.blocks) {
    if (blockIds.has(block.id)) {
      issues.push({ severity: 'error', message: `重复的元件 id：${block.id}`, blockId: block.id })
    }
    blockIds.add(block.id)
    blocksById.set(block.id, block)

    const definition = getBlockDefinition(block.type)
    if (!definition) {
      issues.push({
        severity: 'error',
        message: `未知元件类型「${block.type}」（${block.name}）`,
        blockId: block.id,
      })
      continue
    }

    if (!Number.isInteger(block.trigger.period) || block.trigger.period < 1) {
      issues.push({
        severity: 'error',
        message: `「${block.name}」触发周期必须是正整数`,
        blockId: block.id,
      })
    }
    if (
      !Number.isInteger(block.trigger.offset) ||
      block.trigger.offset < 0 ||
      block.trigger.offset >= block.trigger.period
    ) {
      issues.push({
        severity: 'error',
        message: `「${block.name}」触发偏移必须位于 0..period-1`,
        blockId: block.id,
      })
    }
    if (!Number.isInteger(block.trigger.priority)) {
      issues.push({
        severity: 'error',
        message: `「${block.name}」触发优先级必须是整数`,
        blockId: block.id,
      })
    }

    const params = resolveParams(definition, block.params)

    for (const field of definition.fields) {
      const value = params[field.key]
      if (field.kind === 'number') {
        validateNumberField(field, value, issues, block)
      } else if (field.kind === 'select') {
        const allowed = field.options.some((option) => option.value === value)
        if (!allowed) {
          issues.push({
            severity: 'error',
            message: `「${block.name}」参数 ${field.label} 的取值无效`,
            blockId: block.id,
          })
        }
      } else if (field.kind === 'boolean' && typeof value !== 'boolean') {
        issues.push({
          severity: 'error',
          message: `「${block.name}」参数 ${field.label} 必须是布尔值`,
          blockId: block.id,
        })
      } else if (field.kind === 'text' && typeof value !== 'string') {
        issues.push({
          severity: 'error',
          message: `「${block.name}」参数 ${field.label} 必须是文本`,
          blockId: block.id,
        })
      }
    }

    if (block.type === 'variable') {
      const name = block.name.trim()
      const duplicate = variableNames.get(name)
      if (duplicate) {
        issues.push({
          severity: 'error',
          message: `变量名「${name}」重复（${duplicate} 与 ${block.id}）`,
          blockId: block.id,
        })
      } else {
        variableNames.set(name, block.id)
      }
    }

    if (block.type === 'sum') {
      const signs = params.signs
      if (
        !Array.isArray(signs) ||
        signs.length !== definition.inputs.length ||
        !signs.every(finite)
      ) {
        issues.push({
          severity: 'error',
          message: `「${block.name}」输入符号必须是长度 ${definition.inputs.length} 的数值数组`,
          blockId: block.id,
        })
      }
    }

    if (block.type === 'stateSpace') {
      validateStateSpace(block, params, issues)
    }

    if (
      ['pOnly', 'pi', 'pd', 'pid', 'pr', 'qpr'].includes(block.type) &&
      finite(params.outMin) &&
      finite(params.outMax) &&
      params.outMin > params.outMax
    ) {
      issues.push({
        severity: 'error',
        message: `「${block.name}」输出下限不能大于上限`,
        blockId: block.id,
      })
    }

    if (block.type === 'lc') {
      for (const [key, label] of [
        ['l', '电感 L'],
        ['c', '电容 C'],
        ['r', '负载 R'],
      ] as const) {
        const value = params[key]
        if (finite(value) && value <= 0) {
          issues.push({
            severity: 'error',
            message: `「${block.name}」${label} 必须大于 0`,
            blockId: block.id,
          })
        }
      }
    }

    if (block.type === 'firstOrder') {
      const tau = params.tau
      if (finite(tau) && tau <= 0) {
        issues.push({
          severity: 'error',
          message: `「${block.name}」时间常数 τ 必须大于 0`,
          blockId: block.id,
        })
      }
    }

    if (block.type === 'scope') {
      const bufferSize = params.bufferSize
      const timeWindow = params.timeWindow
      if (!Number.isInteger(bufferSize) || (bufferSize as number) < 100) {
        issues.push({
          severity: 'error',
          message: `「${block.name}」缓冲点数必须是不小于 100 的整数`,
          blockId: block.id,
        })
      }
      if (finite(timeWindow) && timeWindow <= 0) {
        issues.push({
          severity: 'error',
          message: `「${block.name}」显示时间窗必须大于 0`,
          blockId: block.id,
        })
      }
    }
  }

  for (const connection of project.connections) {
    if (connectionIds.has(connection.id)) {
      issues.push({
        severity: 'error',
        message: `重复的连线 id：${connection.id}`,
        connectionId: connection.id,
      })
    }
    connectionIds.add(connection.id)

    const source = blocksById.get(connection.from.blockId)
    const target = blocksById.get(connection.to.blockId)

    if (!source) {
      issues.push({
        severity: 'error',
        message: `连线 ${connection.id} 的源元件不存在`,
        connectionId: connection.id,
      })
      continue
    }
    if (!target) {
      issues.push({
        severity: 'error',
        message: `连线 ${connection.id} 的目标元件不存在`,
        connectionId: connection.id,
      })
      continue
    }

    const sourceDefinition = getBlockDefinition(source.type)
    const targetDefinition = getBlockDefinition(target.type)
    if (!sourceDefinition || !targetDefinition) {
      continue
    }

    if (!sourceDefinition.outputs.some((port) => port.id === connection.from.port)) {
      issues.push({
        severity: 'error',
        message: `连线 ${connection.id} 的源端口「${connection.from.port}」不存在`,
        connectionId: connection.id,
      })
    }
    if (!targetDefinition.inputs.some((port) => port.id === connection.to.port)) {
      issues.push({
        severity: 'error',
        message: `连线 ${connection.id} 的目标端口「${connection.to.port}」不存在`,
        connectionId: connection.id,
      })
    }

    const targetKey = `${connection.to.blockId}:${connection.to.port}`
    if (targetPorts.has(targetKey)) {
      issues.push({
        severity: 'error',
        message: `「${target.name}」的端口 ${connection.to.port} 被重复连接`,
        connectionId: connection.id,
      })
    } else {
      targetPorts.set(targetKey, connection.id)
    }
  }

  for (const block of project.blocks) {
    const definition = getBlockDefinition(block.type)
    if (!definition) {
      continue
    }

    const connectedPorts = new Set(
      project.connections
        .filter((connection) => connection.to.blockId === block.id)
        .map((connection) => connection.to.port),
    )

    for (const input of definition.inputs) {
      if (!input.optional && !connectedPorts.has(input.id)) {
        issues.push({
          severity: 'error',
          message: `「${block.name}」必需输入 ${input.label} 未连接`,
          blockId: block.id,
        })
      }
    }

    if (block.type === 'scope') {
      const connectedCount = definition.inputs.filter((input) =>
        connectedPorts.has(input.id),
      ).length
      if (connectedCount === 0) {
        issues.push({
          severity: 'warning',
          message: `「${block.name}」尚未连接任何通道`,
          blockId: block.id,
        })
      }
    }
  }

  return issues
}

export function hasErrors(issues: ValidationIssue[]): boolean {
  return issues.some((issue) => issue.severity === 'error')
}
