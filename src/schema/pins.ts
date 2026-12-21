import {
  COMPONENT_DONE_PORT_ID,
  COMPONENT_INPUT_TYPE,
  COMPONENT_OUTPUT_TYPE,
  COMPONENT_TRIGGER_PORT_ID,
  getDefinitionForBlock,
} from '../components/definitions'
import type { BlockInstance, ComponentDefinition, Connection, Project } from './project'

export type PinDirection = 'input' | 'output'

export type PinSeverity = 'error' | 'warning'

export type PinReason = 'required-input-missing' | 'optional-input-unconnected' | 'unused-output'

export interface PinIssue {
  scopeKind: 'project' | 'component'
  /** 组件定义 id；顶层工程为空。 */
  componentId?: string
  /** 可读作用域，如“工程「测试」” / “组件「控制区段」”。 */
  scope: string
  blockId: string
  blockName: string
  blockType: string
  direction: PinDirection
  portId: string
  portLabel: string
  portKind: 'number' | 'bool' | 'trigger'
  optional?: boolean
  reason: PinReason
  severity: PinSeverity
  message: string
}

export interface PinAuditResult {
  ok: boolean
  summary: {
    total: number
    errors: number
    warnings: number
    unconnectedInputs: number
    unconnectedOutputs: number
  }
  pins: PinIssue[]
}

function portKey(blockId: string, portId: string): string {
  return `${blockId}\u0000${portId}`
}

function auditGraphPins(
  blocks: BlockInstance[],
  connections: Connection[],
  options: {
    project: Project
    scopeKind: 'project' | 'component'
    componentId?: string
    scope: string
  },
): PinIssue[] {
  const { project, scopeKind, componentId, scope } = options
  const connectedInputs = new Set(
    connections.map((connection) => portKey(connection.to.blockId, connection.to.port)),
  )
  const connectedOutputs = new Set(
    connections.map((connection) => portKey(connection.from.blockId, connection.from.port)),
  )
  const triggered = new Set(
    connections
      .filter((connection) => connection.to.port === COMPONENT_TRIGGER_PORT_ID)
      .map((connection) => connection.to.blockId),
  )
  const issues: PinIssue[] = []
  for (const block of blocks) {
    const definition = getDefinitionForBlock(
      block,
      project.components,
      project.functionModules ?? [],
      { includeDone: triggered.has(block.id) },
    )
    if (!definition) {
      continue
    }
    const inputValues = block.inputValues ?? {}
    for (const input of definition.inputs) {
      // 系统可选触发输入不参与空引脚检查。
      if (input.id === COMPONENT_TRIGGER_PORT_ID) {
        continue
      }
      // 组件输入接口的外部输入由实例端口自动接入。
      if (block.type === COMPONENT_INPUT_TYPE && input.id === 'in') {
        continue
      }
      // 示波器多通道均为可选，未用通道是正常情况。
      if (block.type === 'scope' && input.optional) {
        continue
      }
      if (connectedInputs.has(portKey(block.id, input.id))) {
        continue
      }
      const rawValue = inputValues[input.id]
      if (typeof rawValue === 'number' && Number.isFinite(rawValue)) {
        // 已通过 inputValues 设定常数，不是空引脚。
        continue
      }
      const optional = input.optional === true
      const portKind =
        input.kind === 'trigger' ? 'trigger' : input.kind === 'bool' ? 'bool' : 'number'
      const reason: PinReason = optional ? 'optional-input-unconnected' : 'required-input-missing'
      const severity: PinSeverity = optional ? 'warning' : 'error'
      issues.push({
        scopeKind,
        ...(componentId ? { componentId } : {}),
        scope,
        blockId: block.id,
        blockName: block.name,
        blockType: block.type,
        direction: 'input',
        portId: input.id,
        portLabel: input.label,
        portKind,
        ...(optional ? { optional: true } : {}),
        reason,
        severity,
        message: optional
          ? `「${block.name}」可选输入 ${input.label}（${input.id}）未连接`
          : `「${block.name}」必需输入 ${input.label}（${input.id}）未连接，也没有设定值`,
      })
    }
    for (const output of definition.outputs) {
      if (output.id === COMPONENT_DONE_PORT_ID) {
        continue
      }
      // 组件输出接口的外部输出由实例端口自动消费。
      if (block.type === COMPONENT_OUTPUT_TYPE && output.id === 'y') {
        continue
      }
      if (connectedOutputs.has(portKey(block.id, output.id))) {
        continue
      }
      const portKind =
        output.kind === 'trigger' ? 'trigger' : output.kind === 'bool' ? 'bool' : 'number'
      issues.push({
        scopeKind,
        ...(componentId ? { componentId } : {}),
        scope,
        blockId: block.id,
        blockName: block.name,
        blockType: block.type,
        direction: 'output',
        portId: output.id,
        portLabel: output.label,
        portKind,
        reason: 'unused-output',
        severity: 'warning',
        message: `「${block.name}」输出 ${output.label}（${output.id}）未连接（未使用）`,
      })
    }
  }
  return issues
}

/**
 * 检查工程顶层与自定义组件内部的空引脚：
 * - 必需输入未连接且没有 inputValues → error；
 * - 可选输入未连接、输出未连接 → warning；
 * - 跳过系统端口 __trigger / __done、组件外部接口自动端口、示波器可选通道与内置组件内部图。
 */
export function auditProjectPins(
  project: Project,
  options: { strict?: boolean } = {},
): PinAuditResult {
  const pins: PinIssue[] = []
  pins.push(
    ...auditGraphPins(project.blocks, project.connections, {
      project,
      scopeKind: 'project',
      scope: `工程「${project.meta.name}」`,
    }),
  )
  const customComponents: ComponentDefinition[] = project.components.filter(
    (component) => !component.id.startsWith('builtin.'),
  )
  for (const component of customComponents) {
    pins.push(
      ...auditGraphPins(component.blocks, component.connections, {
        project,
        scopeKind: 'component',
        componentId: component.id,
        scope: `组件「${component.name}」`,
      }),
    )
  }
  const errors = pins.filter((pin) => pin.severity === 'error').length
  const warnings = pins.length - errors
  return {
    ok: options.strict ? pins.length === 0 : errors === 0,
    summary: {
      total: pins.length,
      errors,
      warnings,
      unconnectedInputs: pins.filter((pin) => pin.direction === 'input').length,
      unconnectedOutputs: pins.filter((pin) => pin.direction === 'output').length,
    },
    pins,
  }
}

export function formatPinIssue(issue: PinIssue): string {
  const direction = issue.direction === 'input' ? '输入' : '输出'
  const descriptor =
    issue.reason === 'required-input-missing'
      ? '必需输入未连接且无设定值'
      : issue.reason === 'optional-input-unconnected'
        ? '可选输入未连接'
        : '输出未连接（未使用）'
  const level = issue.severity === 'error' ? '错误' : '提醒'
  return `[${level}] [${issue.scope}] ${issue.blockName}（${issue.blockId}）${direction} ${issue.portLabel}（${issue.portId}，${issue.portKind}）${descriptor}`
}
