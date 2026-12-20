import { Handle, Position } from '@xyflow/react'
import type { ComponentFrameBlock, ComponentFrameLayout } from '../../layout/componentFrame'
import {
  COMPONENT_BLOCK_TYPE,
  COMPONENT_DONE_PORT_ID,
  COMPONENT_INPUT_TYPE,
  COMPONENT_OUTPUT_TYPE,
  COMPONENT_PARAM_TYPE,
  COMPONENT_TRIGGER_PORT_ID,
  findComponentDefinition,
  getDefinitionForBlock,
  getResolvedComponentParams,
  isParamBinding,
} from '../../components/definitions'
import type { BlockDefinition } from '../../blocks/catalog'
import type { FeedbackInput } from '../feedbackEdges'
import type {
  BlockInstance,
  ComponentDefinition,
  FunctionModuleDefinition,
} from '../../schema/project'
import {
  GROUP_HEADER_HEIGHT,
  GROUP_PORT_ROW_HEIGHT,
  resolveComponentPresentation,
} from '../../layout/componentFrame'

const PREVIEW_PORT_TOP = 36
const PREVIEW_PORT_STEP = 15

export interface ComponentGroupViewProps {
  component: ComponentDefinition
  instanceBlock: BlockInstance
  layout: ComponentFrameLayout
  components: ComponentDefinition[]
  functionModules: FunctionModuleDefinition[]
  definition: BlockDefinition
  connectedPorts: ReadonlySet<string>
  incomingSources: ReadonlyMap<string, { blockId: string; port: string }>
  signalTypes: ReadonlyMap<string, 'number' | 'bool' | 'trigger'>
  feedbackInputs: ReadonlyMap<string, FeedbackInput['kind']>
  debugValues?: Record<string, number>
  onSourcePortClick?: (portId: string) => void
}

function formatPreviewValue(value: unknown): string {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? String(Number(value.toPrecision(4))) : '—'
  }
  if (typeof value === 'boolean') {
    return value ? '开' : '关'
  }
  if (Array.isArray(value)) {
    return value
      .map((item) => (typeof item === 'number' ? formatPreviewValue(item) : String(item)))
      .join(',')
  }
  if (typeof value === 'string') {
    return value.length > 0 ? value : '—'
  }
  if (value === null || value === undefined) {
    return '—'
  }
  return JSON.stringify(value)
}

function resolveParams(
  block: BlockInstance,
  parentParams?: Record<string, unknown>,
): Record<string, unknown> {
  const resolved: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(block.params)) {
    resolved[key] = parentParams && isParamBinding(value) ? parentParams[value.$param] : value
  }
  return resolved
}

function blockParamSummary(
  block: BlockInstance,
  definition: BlockDefinition | undefined,
  resolvedParams: Record<string, unknown>,
  instanceBlock: BlockInstance,
): string[] {
  if (block.type === COMPONENT_PARAM_TYPE) {
    const paramId = typeof block.params.paramId === 'string' ? block.params.paramId : ''
    return [
      `${paramId || '参数'} = ${formatPreviewValue(resolvedParams[paramId] ?? block.params.value)}`,
    ]
  }
  if (block.type === COMPONENT_INPUT_TYPE) {
    const portId = typeof block.params.portId === 'string' ? block.params.portId : ''
    const fallback = portId ? instanceBlock.inputValues?.[portId] : undefined
    return [
      `← 输入 ${portId || '—'}${
        typeof fallback === 'number' && Number.isFinite(fallback)
          ? `（预设 ${formatPreviewValue(fallback)}）`
          : ''
      }`,
    ]
  }
  if (block.type === COMPONENT_OUTPUT_TYPE) {
    const portId = typeof block.params.portId === 'string' ? block.params.portId : ''
    return [`→ 输出 ${portId || '—'}`]
  }
  const resolved = resolveParams(block, resolvedParams)
  const fields = definition?.fields ?? []
  const keys =
    definition?.nodeFields && definition.nodeFields.length > 0
      ? definition.nodeFields
      : fields.slice(0, 3).map((field) => field.key)
  const lines: string[] = []
  for (const key of keys) {
    if (!Object.prototype.hasOwnProperty.call(resolved, key)) {
      continue
    }
    const field = fields.find((candidate) => candidate.key === key)
    const label = field?.label ?? key
    lines.push(`${label} = ${formatPreviewValue(resolved[key])}`)
    if (lines.length >= 3) {
      break
    }
  }
  if (lines.length === 0 && typeof resolved.value === 'number') {
    lines.push(`值 = ${formatPreviewValue(resolved.value)}`)
  }
  if (block.type === COMPONENT_BLOCK_TYPE) {
    const componentId = typeof block.params.componentId === 'string' ? block.params.componentId : ''
    return [componentId ? `组件 ${componentId}` : '组件']
  }
  return lines
}

function portKind(
  definition:
    | {
        inputs?: Array<{ id: string; kind?: string }>
        outputs?: Array<{ id: string; kind?: string }>
      }
    | undefined,
  portId: string,
  direction: 'input' | 'output',
): 'number' | 'bool' | 'trigger' {
  const ports = direction === 'input' ? definition?.inputs : definition?.outputs
  const port = ports?.find((candidate) => candidate.id === portId)
  return port?.kind === 'trigger' ? 'trigger' : port?.kind === 'bool' ? 'bool' : 'number'
}

function connectionStyle(kind: 'number' | 'bool' | 'trigger'): string {
  return kind === 'trigger'
    ? 'var(--signal-trigger, #e879f9)'
    : kind === 'bool'
      ? 'var(--signal-bool, #9bd49d)'
      : 'var(--signal-number, #8aa0bd)'
}

interface FrameContentProps {
  component: ComponentDefinition
  instanceBlock: BlockInstance
  layout: ComponentFrameLayout
  components: ComponentDefinition[]
  functionModules: FunctionModuleDefinition[]
  parentParams?: Record<string, unknown>
  depth: number
}

function FrameContent({
  component,
  instanceBlock,
  layout,
  components,
  functionModules,
  parentParams,
  depth,
}: FrameContentProps) {
  const resolvedParams = getResolvedComponentParams(instanceBlock, component, parentParams)
  const triggeredIds = new Set(
    component.connections
      .filter((connection) =>
        connection.to.blockId === undefined
          ? false
          : connection.to.port === COMPONENT_TRIGGER_PORT_ID,
      )
      .map((connection) => connection.to.blockId),
  )
  const entryById = new Map<string, ComponentFrameBlock>(
    layout.blocks.map((entry) => [entry.block.id, entry]),
  )
  const definitions = new Map<string, BlockDefinition | undefined>()
  for (const entry of layout.blocks) {
    definitions.set(
      entry.block.id,
      getDefinitionForBlock(entry.block, components, functionModules, {
        includeDone: triggeredIds.has(entry.block.id),
      }),
    )
  }

  const endpointFor = (
    block: BlockInstance,
    entry: ComponentFrameBlock,
    portId: string,
    direction: 'input' | 'output',
  ): { x: number; y: number } | null => {
    const definition = definitions.get(block.id)
    if (entry.nested) {
      const nestedId = typeof block.params.componentId === 'string' ? block.params.componentId : ''
      const nestedComponent = findComponentDefinition(components, nestedId)
      if (!nestedComponent) {
        return null
      }
      const nestedDefinition = getDefinitionForBlock(block, components, functionModules, {
        includeDone: triggeredIds.has(block.id),
      })
      const ports =
        direction === 'input' ? (nestedDefinition?.inputs ?? []) : (nestedDefinition?.outputs ?? [])
      const index = Math.max(
        0,
        ports.findIndex((port) => port.id === portId),
      )
      return {
        x: direction === 'input' ? entry.x : entry.x + entry.width,
        y:
          entry.y + GROUP_HEADER_HEIGHT + index * GROUP_PORT_ROW_HEIGHT + GROUP_PORT_ROW_HEIGHT / 2,
      }
    }
    const ports = direction === 'input' ? (definition?.inputs ?? []) : (definition?.outputs ?? [])
    const index = Math.max(
      0,
      ports.findIndex((port) => port.id === portId),
    )
    const y = Math.min(
      entry.y + entry.height - 10,
      entry.y + PREVIEW_PORT_TOP + index * PREVIEW_PORT_STEP,
    )
    return {
      x: direction === 'input' ? entry.x : entry.x + entry.width,
      y,
    }
  }

  const previewLeft = layout.preview.x
  const previewTop = layout.preview.y
  return (
    <div
      className="group-preview-canvas"
      style={{
        left: previewLeft,
        top: previewTop,
        width: layout.preview.width,
        height: layout.preview.height,
      }}
    >
      <svg
        className="group-preview-svg"
        width={layout.preview.width}
        height={layout.preview.height}
        aria-hidden="true"
      >
        {component.connections.map((connection) => {
          const sourceEntry = entryById.get(connection.from.blockId)
          const targetEntry = entryById.get(connection.to.blockId)
          if (!sourceEntry || !targetEntry) {
            return null
          }
          const source = endpointFor(sourceEntry.block, sourceEntry, connection.from.port, 'output')
          const target = endpointFor(targetEntry.block, targetEntry, connection.to.port, 'input')
          if (!source || !target) {
            return null
          }
          const sx = source.x - previewLeft
          const sy = source.y - previewTop
          const tx = target.x - previewLeft
          const ty = target.y - previewTop
          const gap = Math.max(20, Math.abs(tx - sx) * 0.4)
          const kind = portKind(
            definitions.get(sourceEntry.block.id),
            connection.from.port,
            'output',
          )
          return (
            <path
              key={connection.id}
              d={`M ${sx} ${sy} C ${sx + gap} ${sy}, ${tx - gap} ${ty}, ${tx} ${ty}`}
              fill="none"
              stroke={connectionStyle(kind)}
              strokeWidth={1.4}
              strokeOpacity={0.85}
            />
          )
        })}
      </svg>

      {layout.blocks.map((entry) => {
        const definition = definitions.get(entry.block.id)
        const localX = entry.x - previewLeft
        const localY = entry.y - previewTop
        const block = entry.block
        const isInterface =
          block.type === COMPONENT_INPUT_TYPE ||
          block.type === COMPONENT_OUTPUT_TYPE ||
          block.type === COMPONENT_PARAM_TYPE
        const nestedComponent =
          block.type === COMPONENT_BLOCK_TYPE
            ? findComponentDefinition(
                components,
                typeof block.params.componentId === 'string' ? block.params.componentId : '',
              )
            : undefined
        if (
          entry.nested &&
          nestedComponent &&
          resolveComponentPresentation(nestedComponent) === 'group' &&
          depth < 4
        ) {
          return (
            <div
              key={block.id}
              className="group-preview-nested"
              style={{
                left: localX,
                top: localY,
                width: entry.width,
                height: entry.height,
              }}
              title={`嵌套分组组件：${nestedComponent.name}`}
            >
              <div className="group-preview-nested-header">
                <span className="flow-node-dot" aria-hidden="true" />
                <span>{block.name}</span>
                <span className="group-preview-badge">分组</span>
              </div>
              <FrameContent
                component={nestedComponent}
                instanceBlock={block}
                layout={entry.nested}
                components={components}
                functionModules={functionModules}
                parentParams={resolvedParams}
                depth={depth + 1}
              />
            </div>
          )
        }
        const lines = blockParamSummary(block, definition, resolvedParams, instanceBlock)
        return (
          <div
            key={block.id}
            className={`group-preview-block${isInterface ? ' group-preview-interface' : ''}${
              block.type === COMPONENT_BLOCK_TYPE ? ' group-preview-component' : ''
            }`}
            style={{
              left: localX,
              top: localY,
              width: entry.width,
              height: entry.height,
            }}
            title={block.name}
          >
            <div className="group-preview-block-header">
              <span className="flow-node-dot" aria-hidden="true" />
              <span className="group-preview-block-name">{block.name}</span>
            </div>
            {definition && definition.label !== block.name && (
              <div className="group-preview-block-type">{definition.label}</div>
            )}
            {lines.length > 0 && (
              <div className="group-preview-block-params">
                {lines.map((line) => (
                  <span key={line}>{line}</span>
                ))}
              </div>
            )}
          </div>
        )
      })}
      {layout.blocks.length === 0 && (
        <div className="group-preview-empty">空组件（双击进入编辑添加内部元件）</div>
      )}
    </div>
  )
}

export default function ComponentGroupView({
  component,
  instanceBlock,
  layout,
  components,
  functionModules,
  definition,
  connectedPorts,
  incomingSources,
  signalTypes,
  feedbackInputs,
  debugValues,
  onSourcePortClick,
}: ComponentGroupViewProps) {
  const inputKinds = new Map<string, 'number' | 'bool' | 'trigger'>()
  const inputFallbacks = new Map<string, number>()
  for (const port of definition.inputs) {
    const source = incomingSources.get(port.id)
    const sourceKind = source ? signalTypes.get(`${source.blockId}:${source.port}`) : undefined
    const kind =
      port.kind ??
      (port.id === COMPONENT_TRIGGER_PORT_ID ? 'trigger' : undefined) ??
      (sourceKind && sourceKind !== 'number' ? sourceKind : 'number')
    inputKinds.set(port.id, kind)
    const connected = connectedPorts.has(port.id)
    const raw = instanceBlock.inputValues?.[port.id]
    if (
      !connected &&
      port.id !== COMPONENT_TRIGGER_PORT_ID &&
      typeof raw === 'number' &&
      Number.isFinite(raw)
    ) {
      inputFallbacks.set(port.id, raw)
    }
  }

  return (
    <>
      <div
        className="flow-group-port-rail flow-group-port-rail-input"
        style={{ top: layout.headerHeight, width: layout.inputRailWidth }}
      >
        {definition.inputs.map((port) => {
          const connected = connectedPorts.has(port.id)
          const fallbackValue = inputFallbacks.get(port.id)
          const missing = !port.optional && !connected && fallbackValue === undefined
          const kind = inputKinds.get(port.id) ?? 'number'
          const feedbackKind = feedbackInputs.get(port.id)
          return (
            <div
              className={`flow-port flow-port-input flow-port-${kind}${
                fallbackValue !== undefined ? ' flow-port-has-param' : ''
              }${fallbackValue !== undefined ? ' flow-port-constant-active' : ''}`}
              key={`group-in-${port.id}`}
            >
              <Handle
                className="flow-handle"
                type="target"
                position={Position.Left}
                id={port.id}
                isConnectable
              />
              {fallbackValue !== undefined && (
                <span className="flow-port-constant-x" aria-hidden="true" />
              )}
              <span className="flow-port-label">{port.label}</span>
              {feedbackKind && (
                <span
                  className={`flow-port-delay-badge flow-port-delay-badge-${feedbackKind}`}
                  title={
                    feedbackKind === 'explicit'
                      ? '反馈回边（经显式 z⁻¹ 元件断开）：本 tick 末采样输入，下一 tick 输出（延迟 1 tick）'
                      : '反馈回边：该输入读取上一 tick 的快照（延迟 1 tick）'
                  }
                >
                  z⁻¹
                </span>
              )}
              {missing && (
                <span
                  className="flow-port-required"
                  title="必需输入未连接，也没有设定值：请连接输入或填写设定值"
                />
              )}
              {fallbackValue !== undefined ? (
                <span
                  className="flow-port-param flow-port-param-constant"
                  title="端口未接线：使用直接设定的常数；接线后该值自动停用"
                >
                  {formatPreviewValue(fallbackValue)}
                  {port.unit && <em>{port.unit}</em>}
                </span>
              ) : (
                port.unit && <span className="flow-port-unit">{port.unit}</span>
              )}
            </div>
          )
        })}
      </div>

      <div
        className="flow-group-port-rail flow-group-port-rail-output"
        style={{ top: layout.headerHeight, width: layout.outputRailWidth }}
      >
        {definition.outputs.map((port) => {
          const signalType =
            signalTypes.get(`${instanceBlock.id}:${port.id}`) ??
            (port.kind === 'trigger' ? 'trigger' : port.kind === 'bool' ? 'bool' : 'number')
          const isDonePort = port.id === COMPONENT_DONE_PORT_ID
          const debugValue = debugValues?.[port.id]
          return (
            <div
              className={`flow-port flow-port-output flow-port-${signalType}${
                isDonePort ? ' flow-port-system-done' : ''
              }`}
              key={`group-out-${port.id}`}
            >
              {port.unit && <span className="flow-port-unit">{port.unit}</span>}
              <span className="flow-port-label">{port.label}</span>
              {debugValue !== undefined && (
                <span
                  className={`flow-port-debug-value flow-port-debug-value-${signalType}${
                    debugValue >= 0.5 ? ' is-high' : ''
                  }`}
                  title={`${port.id} 当前输出：${debugValue}`}
                >
                  {debugValue}
                </span>
              )}
              <Handle
                className="flow-handle"
                type="source"
                position={Position.Right}
                id={port.id}
                isConnectable
                onClick={(event) => {
                  event.stopPropagation()
                  onSourcePortClick?.(port.id)
                }}
              />
            </div>
          )
        })}
      </div>

      <FrameContent
        component={component}
        instanceBlock={instanceBlock}
        layout={layout}
        components={components}
        functionModules={functionModules}
        depth={0}
      />
    </>
  )
}
