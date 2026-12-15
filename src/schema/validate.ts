import { resolveParams, type ParamField } from '../blocks/catalog'
import {
  COMPONENT_BLOCK_TYPE,
  COMPONENT_INPUT_TYPE,
  COMPONENT_OUTPUT_TYPE,
  COMPONENT_PARAM_TYPE,
  COMPONENT_TRIGGER_PORT_ID,
  getDefinitionForBlock,
  isParamBinding,
} from '../components/definitions'
import { FUNCTION_BLOCK_TYPE } from '../functions/definitions'
import { functionDefinitionSchema, type FunctionDefinition } from '../functions/types'
import { checkConstexprMark } from '../engine/constexpr'
import type {
  BlockInstance,
  ComponentDefinition,
  ComponentParam,
  Connection,
  Project,
} from './project'

export type IssueSeverity = 'error' | 'warning'

export interface ValidationIssue {
  severity: IssueSeverity
  message: string
  blockId?: string
  connectionId?: string
  /** 运行时错误会带上该标记，诊断面板据此避免重复拼接元件名。 */
  source?: 'compile' | 'runtime'
}

function finite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function validateFunctionDefinition(
  definition: FunctionDefinition,
  block: BlockInstance,
  issues: ValidationIssue[],
): void {
  const portIds = new Set<string>()
  for (const port of [...definition.inputs, ...definition.outputs]) {
    if (portIds.has(port.id)) {
      issues.push({
        severity: 'error',
        message: `函数「${definition.name}」接口 id 重复：${port.id}`,
        blockId: block.id,
      })
    }
    portIds.add(port.id)
  }
  const paramIds = new Set<string>()
  for (const param of definition.params) {
    if (param.id === 'functionDefinition' || param.id === 'componentId' || paramIds.has(param.id)) {
      issues.push({
        severity: 'error',
        message: `函数「${definition.name}」参数 id 重复或保留：${param.id}`,
        blockId: block.id,
      })
    }
    paramIds.add(param.id)
  }
  if (definition.implementation.trim() === '') {
    issues.push({
      severity: 'error',
      message: `函数「${definition.name}」缺少 JS 实现`,
      blockId: block.id,
    })
  }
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

function validateBoundValue(
  field: ParamField,
  rawValue: unknown,
  block: BlockInstance,
  componentParams: ComponentParam[] | undefined,
  issues: ValidationIssue[],
): boolean {
  if (!isParamBinding(rawValue)) {
    return false
  }
  if (!componentParams) {
    issues.push({
      severity: 'error',
      message: `「${block.name}」参数 ${field.label} 不能绑定组件参数（当前不在组件内）`,
      blockId: block.id,
    })
    return true
  }
  if (block.type === COMPONENT_BLOCK_TYPE) {
    issues.push({
      severity: 'error',
      message: `「${block.name}」组件实例参数暂不支持绑定`,
      blockId: block.id,
    })
    return true
  }
  const target = componentParams.find((param) => param.id === rawValue.$param)
  if (!target) {
    issues.push({
      severity: 'error',
      message: `「${block.name}」绑定参数 ${rawValue.$param} 不存在`,
      blockId: block.id,
    })
    return true
  }
  const expectedKind =
    field.kind === 'number' ? 'number' : field.kind === 'json' ? null : field.kind
  if (expectedKind && target.kind !== expectedKind) {
    issues.push({
      severity: 'error',
      message: `「${block.name}」参数 ${field.label} 的绑定类型不匹配`,
      blockId: block.id,
    })
  }
  return true
}

interface GraphValidateOptions {
  components: ComponentDefinition[]
  componentParams?: ComponentParam[]
  insideComponent?: boolean
  label?: string
}

function validateGraph(
  blocks: BlockInstance[],
  connections: Connection[],
  issues: ValidationIssue[],
  options: GraphValidateOptions,
): void {
  const blockIds = new Set<string>()
  const connectionIds = new Set<string>()
  const variableNames = new Map<string, string>()
  const targetPorts = new Map<string, string>()
  const blocksById = new Map<string, BlockInstance>()

  for (const block of blocks) {
    if (blockIds.has(block.id)) {
      issues.push({ severity: 'error', message: `重复的元件 id：${block.id}`, blockId: block.id })
    }
    blockIds.add(block.id)
    blocksById.set(block.id, block)

    if (
      (block.type === COMPONENT_INPUT_TYPE ||
        block.type === COMPONENT_OUTPUT_TYPE ||
        block.type === COMPONENT_PARAM_TYPE) &&
      !options.insideComponent
    ) {
      issues.push({
        severity: 'error',
        message: `组件接口块只能出现在组件编辑器中（${block.name}）`,
        blockId: block.id,
      })
      continue
    }
    if (options.insideComponent && block.type === 'scope') {
      issues.push({
        severity: 'error',
        message: `组件内部暂不支持示波器：${block.name}`,
        blockId: block.id,
      })
    }

    if (block.type === FUNCTION_BLOCK_TYPE) {
      const parsed = functionDefinitionSchema.safeParse(block.params.functionDefinition)
      if (!parsed.success) {
        issues.push({
          severity: 'error',
          message: `「${block.name}」的函数定义无效：${parsed.error.issues
            .map((issue) => issue.message)
            .join('；')}`,
          blockId: block.id,
        })
        continue
      }
      validateFunctionDefinition(parsed.data, block, issues)
    }

    const definition = getDefinitionForBlock(block, options.components)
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
    const semanticParams: Record<string, unknown> = { ...params }
    if (options.componentParams) {
      for (const [key, value] of Object.entries(semanticParams)) {
        if (isParamBinding(value)) {
          const param = options.componentParams.find((entry) => entry.id === value.$param)
          if (param) {
            semanticParams[key] = structuredClone(param.defaultValue)
          }
        }
      }
    }

    for (const field of definition.fields) {
      const rawValue = block.params[field.key]
      if (validateBoundValue(field, rawValue, block, options.componentParams, issues)) {
        continue
      }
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
      const signs = semanticParams.signs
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

    if (
      ['pOnly', 'pi', 'pd', 'pid', 'pr', 'qpr'].includes(block.type) &&
      finite(semanticParams.outMin) &&
      finite(semanticParams.outMax) &&
      semanticParams.outMin > semanticParams.outMax
    ) {
      issues.push({
        severity: 'error',
        message: `「${block.name}」输出下限不能大于上限`,
        blockId: block.id,
      })
    }

    if (block.type === 'scope') {
      const bufferSize = semanticParams.bufferSize
      const timeWindow = semanticParams.timeWindow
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
      const triggerHoldoff = semanticParams.triggerHoldoff
      if (finite(triggerHoldoff) && triggerHoldoff < 0) {
        issues.push({
          severity: 'error',
          message: `「${block.name}」触发 Holdoff 不能为负数`,
          blockId: block.id,
        })
      }
      const triggerPreFraction = semanticParams.triggerPreFraction
      if (finite(triggerPreFraction) && (triggerPreFraction < 0 || triggerPreFraction > 0.99)) {
        issues.push({
          severity: 'error',
          message: `「${block.name}」预触发比例必须在 0 到 0.99 之间`,
          blockId: block.id,
        })
      }
    }
  }

  for (const connection of connections) {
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

    const sourceDefinition = getDefinitionForBlock(source, options.components)
    const targetDefinition = getDefinitionForBlock(target, options.components)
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

  for (const block of blocks) {
    const definition = getDefinitionForBlock(block, options.components)
    if (!definition) {
      continue
    }

    const connectedPorts = new Set(
      connections
        .filter((connection) => connection.to.blockId === block.id)
        .map((connection) => connection.to.port),
    )
    const inputValues = block.inputValues ?? {}
    const hasInputValue = (portId: string): boolean =>
      typeof inputValues[portId] === 'number' && Number.isFinite(inputValues[portId])

    for (const portId of Object.keys(inputValues)) {
      if (
        portId === COMPONENT_TRIGGER_PORT_ID ||
        !definition.inputs.some((input) => input.id === portId)
      ) {
        issues.push({
          severity: 'error',
          message: `「${block.name}」的输入设定值端口「${portId}」不存在或不支持设定值`,
          blockId: block.id,
        })
      }
    }

    for (const input of definition.inputs) {
      if (block.type === COMPONENT_INPUT_TYPE && input.id === 'in') {
        continue
      }
      if (!input.optional && !connectedPorts.has(input.id) && !hasInputValue(input.id)) {
        issues.push({
          severity: 'error',
          message: `「${block.name}」必需输入 ${input.label} 未连接，也没有设定值；请连接输入或填写设定值`,
          blockId: block.id,
        })
      }
      if (
        (input.kind === 'bool' || input.kind === 'trigger') &&
        hasInputValue(input.id) &&
        inputValues[input.id] !== 0 &&
        inputValues[input.id] !== 1
      ) {
        issues.push({
          severity: 'error',
          message: `「${block.name}」${input.kind === 'bool' ? '布尔' : '触发'}输入 ${input.label} 的设定值只能是 0 或 1`,
          blockId: block.id,
        })
      }
    }

    if (block.type === 'scope') {
      const connectedCount = definition.inputs.filter(
        (input) => connectedPorts.has(input.id) || hasInputValue(input.id),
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
}

function validateComponentDefinition(
  component: ComponentDefinition,
  components: ComponentDefinition[],
  issues: ValidationIssue[],
): void {
  const portIds = new Set<string>()
  for (const port of [...component.inputs, ...component.outputs]) {
    if (port.id === COMPONENT_TRIGGER_PORT_ID) {
      issues.push({
        severity: 'error',
        message: `组件「${component.name}」不能使用保留端口名 ${COMPONENT_TRIGGER_PORT_ID}`,
      })
    }
    if (portIds.has(port.id)) {
      issues.push({
        severity: 'error',
        message: `组件「${component.name}」接口 id 重复：${port.id}`,
      })
    }
    portIds.add(port.id)
  }
  const paramIds = new Set<string>()
  for (const param of component.params) {
    if (param.id === 'componentId' || paramIds.has(param.id)) {
      issues.push({
        severity: 'error',
        message: `组件「${component.name}」参数 id 重复或保留：${param.id}`,
      })
    }
    paramIds.add(param.id)
  }

  const interfacePorts = new Map<string, string>()
  const paramSources = new Map<string, string>()
  for (const block of component.blocks) {
    if (block.type === COMPONENT_INPUT_TYPE || block.type === COMPONENT_OUTPUT_TYPE) {
      const portId = typeof block.params.portId === 'string' ? block.params.portId : ''
      const map = block.type === COMPONENT_INPUT_TYPE ? component.inputs : component.outputs
      if (!map.some((port) => port.id === portId)) {
        issues.push({
          severity: 'error',
          message: `「${block.name}」引用了不存在的组件接口 ${portId}`,
          blockId: block.id,
        })
      } else if (interfacePorts.has(`${block.type}:${portId}`)) {
        issues.push({
          severity: 'error',
          message: `组件接口 ${portId} 存在多个接口块`,
          blockId: block.id,
        })
      } else {
        interfacePorts.set(`${block.type}:${portId}`, block.id)
      }
    } else if (block.type === COMPONENT_PARAM_TYPE) {
      const paramId = typeof block.params.paramId === 'string' ? block.params.paramId : ''
      if (!component.params.some((param) => param.id === paramId)) {
        issues.push({
          severity: 'error',
          message: `「${block.name}」引用了不存在的组件参数 ${paramId}`,
          blockId: block.id,
        })
      } else if (paramSources.has(paramId)) {
        issues.push({
          severity: 'error',
          message: `组件参数 ${paramId} 存在多个参数源`,
          blockId: block.id,
        })
      } else {
        paramSources.set(paramId, block.id)
      }
    }
  }

  for (const port of component.inputs) {
    if (!interfacePorts.has(`${COMPONENT_INPUT_TYPE}:${port.id}`)) {
      issues.push({
        severity: 'error',
        message: `组件「${component.name}」输入接口「${port.label}」没有接口块`,
      })
    }
  }
  for (const port of component.outputs) {
    if (!interfacePorts.has(`${COMPONENT_OUTPUT_TYPE}:${port.id}`)) {
      issues.push({
        severity: 'error',
        message: `组件「${component.name}」输出接口「${port.label}」没有接口块`,
      })
    }
  }

  validateGraph(component.blocks, component.connections, issues, {
    components,
    componentParams: component.params,
    insideComponent: true,
    label: component.name,
  })
  validateConstexprMarks(component.blocks, component.connections, components, issues)
}

function validateConstexprMarks(
  blocks: BlockInstance[],
  connections: Connection[],
  components: ComponentDefinition[],
  issues: ValidationIssue[],
): void {
  for (const block of blocks) {
    if (block.constexpr !== true) {
      continue
    }
    const check = checkConstexprMark(block.id, blocks, connections, components)
    if (!check.ok) {
      issues.push({
        severity: 'warning',
        message: `「${block.name}」标记为 constexpr，但${check.reason}；该块将按普通元件运行`,
        blockId: block.id,
      })
    }
  }
}

function validateComponentCycles(
  components: ComponentDefinition[],
  issues: ValidationIssue[],
): void {
  const byId = new Map(components.map((component) => [component.id, component]))
  const state = new Map<string, 0 | 1 | 2>()
  const visit = (component: ComponentDefinition, path: string[]): void => {
    const current = state.get(component.id) ?? 0
    if (current === 2) {
      return
    }
    if (current === 1) {
      issues.push({
        severity: 'error',
        message: `组件存在循环引用：${[...path, component.name].join(' → ')}`,
      })
      return
    }
    state.set(component.id, 1)
    for (const block of component.blocks) {
      if (block.type !== COMPONENT_BLOCK_TYPE) {
        continue
      }
      const id = typeof block.params.componentId === 'string' ? block.params.componentId : ''
      const child = byId.get(id)
      if (child) {
        visit(child, [...path, component.name])
      }
    }
    state.set(component.id, 2)
  }
  for (const component of components) {
    if ((state.get(component.id) ?? 0) === 0) {
      visit(component, [])
    }
  }
}

export function validateProject(project: Project): ValidationIssue[] {
  const issues: ValidationIssue[] = []

  if (!Number.isInteger(project.global.tickRate) || project.global.tickRate < 1) {
    issues.push({ severity: 'error', message: '全局 tickRate 必须是正整数' })
  }

  const componentIds = new Set<string>()
  for (const component of project.components) {
    if (componentIds.has(component.id)) {
      issues.push({
        severity: 'error',
        message: `重复的组件 id：${component.id}`,
      })
    }
    componentIds.add(component.id)
    validateComponentDefinition(component, project.components, issues)
  }
  validateComponentCycles(project.components, issues)

  validateGraph(project.blocks, project.connections, issues, {
    components: project.components,
  })
  validateConstexprMarks(project.blocks, project.connections, project.components, issues)

  return issues
}

export function hasErrors(issues: ValidationIssue[]): boolean {
  return issues.some((issue) => issue.severity === 'error')
}
