import { PROBE_BLOCK_TYPE, resolveParams, type ParamField } from '../blocks/catalog'
import {
  COMPONENT_BLOCK_TYPE,
  COMPONENT_DONE_PORT_ID,
  COMPONENT_INPUT_TYPE,
  COMPONENT_OUTPUT_TYPE,
  COMPONENT_PARAM_TYPE,
  COMPONENT_TRIGGER_PORT_ID,
  getDefinitionForBlock,
  isParamBinding,
} from '../components/definitions'
import { FUNCTION_BLOCK_TYPE } from '../functions/definitions'
import {
  FUNCTION_CALL_BLOCK_TYPE,
  findFunctionModule,
  moduleGetter,
  resolveFunctionCall,
  validateGetterSelection,
} from '../functions/functionCall'
import { functionDefinitionSchema, type FunctionDefinition } from '../functions/types'
import { checkConstexprMark } from '../engine/constexpr'
import { validateFunctionSource } from './functionSource'
import { isSystemPortId } from './ports'
import { findTriggerDependencyCycles } from './triggerCycles'
import type {
  BlockInstance,
  ComponentDefinition,
  ComponentParam,
  Connection,
  FunctionModuleDefinition,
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

function isAsciiId(id: string): boolean {
  return id.length > 0 && !/[^\x21-\x7E]/.test(id) && !/\s/.test(id)
}

function warnNonAsciiId(
  kind: '块' | '组件' | '函数对象模块',
  id: string,
  issues: ValidationIssue[],
): void {
  if (!isAsciiId(id)) {
    issues.push({
      severity: 'warning',
      message: `${kind} id「${id}」建议使用不重复的英文 / 数字 / 下划线标识；中文显示名称请写在 name`,
    })
  }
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
  functionModules?: FunctionModuleDefinition[]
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
  const triggerConnected = new Set(
    connections
      .filter((connection) => connection.to.port === COMPONENT_TRIGGER_PORT_ID)
      .map((connection) => connection.to.blockId),
  )

  for (const block of blocks) {
    if (blockIds.has(block.id)) {
      issues.push({ severity: 'error', message: `重复的元件 id：${block.id}`, blockId: block.id })
    }
    warnNonAsciiId('块', block.id, issues)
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
    if (options.insideComponent && (block.type === 'scope' || block.type === PROBE_BLOCK_TYPE)) {
      issues.push({
        severity: 'error',
        message: `组件内部暂不支持示波器 / 数显笔：${block.name}`,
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

    if (block.type === FUNCTION_CALL_BLOCK_TYPE) {
      const moduleId = typeof block.params.moduleId === 'string' ? block.params.moduleId : ''
      const methodName = typeof block.params.method === 'string' ? block.params.method : ''
      const resolved = resolveFunctionCall(block, options.functionModules)
      if (!resolved) {
        const module = findFunctionModule(moduleId, options.functionModules)
        issues.push({
          severity: 'error',
          message: module
            ? methodName === 'init'
              ? `「${block.name}」不能把特殊钩子 init 作为画布调用；请在实例初始化参数中配置，或复位/重新创建实例`
              : `「${block.name}」调用的函数对象「${module.name}」没有方法「${methodName}」；动态 setter 已移除，初始化配置请在实例初始化参数中修改`
            : `「${block.name}」引用的函数对象模块「${moduleId || '未填写'}」不存在`,
          blockId: block.id,
        })
        continue
      }
      if (resolved.isGetter) {
        const selection = validateGetterSelection(block, resolved.module)
        if (!selection.ok) {
          issues.push({
            severity: 'error',
            message: `「${block.name}」${selection.reason}`,
            blockId: block.id,
          })
        }
      }
    }

    const definition = getDefinitionForBlock(block, options.components, options.functionModules, {
      includeDone: triggerConnected.has(block.id),
    })
    if (!definition) {
      issues.push({
        severity: 'error',
        message: `未知元件类型「${block.type}」（${block.name}）`,
        blockId: block.id,
      })
      continue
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
      const signalInputCount = definition.inputs.filter(
        (port) => port.id !== COMPONENT_TRIGGER_PORT_ID,
      ).length
      if (!Array.isArray(signs) || signs.length !== signalInputCount || !signs.every(finite)) {
        issues.push({
          severity: 'error',
          message: `「${block.name}」输入符号必须是长度 ${signalInputCount} 的数值数组`,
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

    const sourceDefinition = getDefinitionForBlock(
      source,
      options.components,
      options.functionModules,
      { includeDone: triggerConnected.has(source.id) },
    )
    const targetDefinition = getDefinitionForBlock(
      target,
      options.components,
      options.functionModules,
      { includeDone: triggerConnected.has(target.id) },
    )
    if (!sourceDefinition || !targetDefinition) {
      continue
    }

    const sourcePort = sourceDefinition.outputs.find((port) => port.id === connection.from.port)
    const targetPort = targetDefinition.inputs.find((port) => port.id === connection.to.port)
    if (!sourcePort) {
      if (connection.from.port === COMPONENT_DONE_PORT_ID && !triggerConnected.has(source.id)) {
        issues.push({
          severity: 'error',
          message: `连线 ${connection.id} 无效：只有接入 __trigger 的节点才提供 __done 输出；请先为「${source.name}」接入触发或删除该连线`,
          connectionId: connection.id,
        })
      } else {
        issues.push({
          severity: 'error',
          message: `连线 ${connection.id} 的源端口「${connection.from.port}」不存在`,
          connectionId: connection.id,
        })
      }
    }
    if (!targetPort) {
      issues.push({
        severity: 'error',
        message: `连线 ${connection.id} 的目标端口「${connection.to.port}」不存在`,
        connectionId: connection.id,
      })
    }
    const interfaceAlias =
      source.type === COMPONENT_INPUT_TYPE ||
      source.type === COMPONENT_OUTPUT_TYPE ||
      target.type === COMPONENT_INPUT_TYPE ||
      target.type === COMPONENT_OUTPUT_TYPE
    const acceptsAnySignal = target.type === PROBE_BLOCK_TYPE || target.type === 'scope'
    if (sourcePort && targetPort && !interfaceAlias && !acceptsAnySignal) {
      const sourceTrigger = sourcePort.kind === 'trigger'
      const targetTrigger = targetPort.kind === 'trigger'
      const targetBool = targetPort.kind === 'bool'
      const mismatch =
        (!sourceTrigger && targetTrigger) || (sourceTrigger && !targetTrigger && !targetBool)
      if (mismatch) {
        issues.push({
          severity: 'error',
          message: `连线 ${connection.id} 类型不匹配：触发输出只能连接触发输入或布尔使能，数据输出不能直接连接触发输入`,
          connectionId: connection.id,
        })
      }
    }

    const targetKey = `${connection.to.blockId}:${connection.to.port}`
    if (targetPorts.has(targetKey)) {
      issues.push({
        severity: 'error',
        message:
          connection.to.port === COMPONENT_TRIGGER_PORT_ID
            ? `「${target.name}」的触发输入 __trigger 只能连接一个触发来源（不允许作用域汇合）`
            : `「${target.name}」的端口 ${connection.to.port} 被重复连接`,
        connectionId: connection.id,
      })
    } else {
      targetPorts.set(targetKey, connection.id)
    }
  }

  // 触发依赖不允许成环：任何包含触发语义连线的环都拒绝；纯数据反馈环除外。
  const triggerConnectionIds = new Set<string>()
  for (const connection of connections) {
    if (connection.to.port === COMPONENT_TRIGGER_PORT_ID) {
      triggerConnectionIds.add(connection.id)
      continue
    }
    const source = blocksById.get(connection.from.blockId)
    const target = blocksById.get(connection.to.blockId)
    if (!source || !target) {
      continue
    }
    const sourceDefinition = getDefinitionForBlock(
      source,
      options.components,
      options.functionModules,
      { includeDone: triggerConnected.has(source.id) },
    )
    const targetDefinition = getDefinitionForBlock(
      target,
      options.components,
      options.functionModules,
      { includeDone: triggerConnected.has(target.id) },
    )
    const sourcePort = sourceDefinition?.outputs.find((port) => port.id === connection.from.port)
    const targetPort = targetDefinition?.inputs.find((port) => port.id === connection.to.port)
    if (
      sourcePort?.kind === 'trigger' ||
      targetPort?.kind === 'trigger' ||
      connection.from.port === COMPONENT_DONE_PORT_ID
    ) {
      triggerConnectionIds.add(connection.id)
    }
  }
  for (const cycle of findTriggerDependencyCycles(blocks, connections, triggerConnectionIds)) {
    const triggerConnection = connections.find(
      (connection) => connection.id === cycle.triggerConnectionId,
    )
    issues.push({
      severity: 'error',
      message: `触发依赖不能形成环路（触发不是数据，不允许触发回边与延迟）：连线 ${cycle.triggerConnectionId} 参与了触发依赖环${
        triggerConnection
          ? `（${triggerConnection.from.blockId} → ${triggerConnection.to.blockId}）`
          : ''
      }；请用 bool 标志解耦或改为数据反馈`,
      connectionId: cycle.triggerConnectionId,
    })
  }

  for (const block of blocks) {
    const definition = getDefinitionForBlock(block, options.components, options.functionModules, {
      includeDone: triggerConnected.has(block.id),
    })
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
        portId === COMPONENT_DONE_PORT_ID ||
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
  functionModules: FunctionModuleDefinition[],
  issues: ValidationIssue[],
): void {
  const portIds = new Set<string>()
  for (const port of [...component.inputs, ...component.outputs]) {
    if (isSystemPortId(port.id)) {
      issues.push({
        severity: 'error',
        message: `组件「${component.name}」不能使用保留的系统端口名 ${port.id}`,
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
    functionModules,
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

function validateFunctionModules(
  modules: FunctionModuleDefinition[],
  issues: ValidationIssue[],
): void {
  const moduleIds = new Set<string>()
  for (const module of modules) {
    if (moduleIds.has(module.id)) {
      issues.push({ severity: 'error', message: `重复的函数对象模块 id：${module.id}` })
    }
    warnNonAsciiId('函数对象模块', module.id, issues)
    moduleIds.add(module.id)
    if (module.source.trim() === '') {
      issues.push({
        severity: 'error',
        message: `函数对象模块「${module.name}」缺少 JS 源码`,
      })
    }
    const paramIds = new Set<string>()
    for (const param of module.params) {
      if (
        paramIds.has(param.id) ||
        param.id === 'functionDefinition' ||
        param.id === 'componentId'
      ) {
        issues.push({
          severity: 'error',
          message: `函数对象模块「${module.name}」参数 id 重复或保留：${param.id}`,
        })
      }
      paramIds.add(param.id)
    }
    const methodNames = new Set<string>()
    for (const method of module.methods) {
      if (methodNames.has(method.name)) {
        issues.push({
          severity: 'error',
          message: `函数对象模块「${module.name}」方法名重复：${method.name}`,
        })
      }
      if (method.name === 'init') {
        issues.push({
          severity: 'error',
          message: `函数对象模块「${module.name}」不能把 init 定义为普通方法；init 是自动调用的特殊钩子`,
        })
      }
      methodNames.add(method.name)
      const portIds = new Set<string>()
      for (const port of [...method.inputs, ...method.outputs]) {
        if (isSystemPortId(port.id)) {
          issues.push({
            severity: 'error',
            message: `函数对象模块「${module.name}」方法「${method.name}」不能使用保留系统端口名 ${port.id}`,
          })
        }
        if (portIds.has(port.id)) {
          issues.push({
            severity: 'error',
            message: `函数对象模块「${module.name}」方法「${method.name}」接口 id 重复：${port.id}`,
          })
        }
        portIds.add(port.id)
      }
    }
    const getter = moduleGetter(module)
    if (!getter) {
      issues.push({
        severity: 'warning',
        message: `函数对象模块「${module.name}」缺少特殊固定钩子 getter（建议名 get）；旧工程仍可调用普通方法，但无法使用 getter 节点`,
      })
    } else {
      if (!/^[A-Za-z_$][\w$]*$/.test(getter.name)) {
        issues.push({
          severity: 'error',
          message: `函数对象模块「${module.name}」getter 名称「${getter.name}」不是合法的 JS 标识符`,
        })
      }
      if (getter.name === 'init') {
        issues.push({
          severity: 'error',
          message: `函数对象模块「${module.name}」getter 不能命名为 init`,
        })
      }
      if (methodNames.has(getter.name)) {
        issues.push({
          severity: 'error',
          message: `函数对象模块「${module.name}」的 getter 名称「${getter.name}」与普通方法重名`,
        })
      }
      const fieldIds = new Set<string>()
      for (const field of getter.fields) {
        if (isSystemPortId(field.id)) {
          issues.push({
            severity: 'error',
            message: `函数对象模块「${module.name}」getter 字段不能使用保留系统端口名 ${field.id}`,
          })
        }
        if (field.id === 'data_ready') {
          issues.push({
            severity: 'error',
            message: `函数对象模块「${module.name}」getter 字段不能使用 data_ready：就绪标志只能由函数体内的 dataReady() 特殊方法读取并清除`,
          })
        }
        if (fieldIds.has(field.id)) {
          issues.push({
            severity: 'error',
            message: `函数对象模块「${module.name}」getter 字段 id 重复：${field.id}`,
          })
        }
        fieldIds.add(field.id)
      }
    }
    if (!module.id.startsWith('builtin.')) {
      for (const sourceIssue of validateFunctionSource(module)) {
        issues.push(sourceIssue)
      }
    }
  }
  const instanceIds = new Set<string>()
  void instanceIds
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
    warnNonAsciiId('组件', component.id, issues)
    componentIds.add(component.id)
    validateComponentDefinition(
      component,
      project.components,
      project.functionModules ?? [],
      issues,
    )
  }
  validateComponentCycles(project.components, issues)
  validateFunctionModules(project.functionModules ?? [], issues)

  validateGraph(project.blocks, project.connections, issues, {
    components: project.components,
    functionModules: project.functionModules ?? [],
  })
  validateConstexprMarks(project.blocks, project.connections, project.components, issues)

  return issues
}

export function hasErrors(issues: ValidationIssue[]): boolean {
  return issues.some((issue) => issue.severity === 'error')
}
