import { Handle, Position } from '@xyflow/react'
import type { ComponentFrameLayout } from '../../layout/componentFrame'
import { COMPONENT_DONE_PORT_ID, COMPONENT_TRIGGER_PORT_ID } from '../../components/definitions'
import type { BlockDefinition } from '../../blocks/catalog'
import type { FeedbackInput } from '../feedbackEdges'
import type { BlockInstance, ComponentDefinition } from '../../schema/project'

function formatPreviewValue(value: unknown): string {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? String(Number(value.toPrecision(4))) : '—'
  }
  return String(value)
}

export interface ComponentFlatViewProps {
  component: ComponentDefinition
  instanceBlock: BlockInstance
  layout: ComponentFrameLayout
  definition: BlockDefinition
  connectedPorts: ReadonlySet<string>
  incomingSources: ReadonlyMap<string, { blockId: string; port: string }>
  signalTypes: ReadonlyMap<string, 'number' | 'bool' | 'trigger'>
  feedbackInputs: ReadonlyMap<string, FeedbackInput['kind']>
  debugValues?: Record<string, number>
  onSourcePortClick?: (portId: string) => void
}

/**
 * 扁平模式组件的外框：只渲染标题下方两侧的组件端口栏与空组件提示，
 * 内部块与内部连线由画布以真实可交互节点（parentId 子节点）叠加渲染。
 */
export default function ComponentFlatView({
  component,
  instanceBlock,
  layout,
  definition,
  connectedPorts,
  incomingSources,
  signalTypes,
  feedbackInputs,
  debugValues,
  onSourcePortClick,
}: ComponentFlatViewProps) {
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
        className="flat-port-rail flat-port-rail-input"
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
              key={`flat-in-${port.id}`}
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
        className="flat-port-rail flat-port-rail-output"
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
              key={`flat-out-${port.id}`}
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

      {component.blocks.length === 0 && (
        <div
          className="flat-preview-empty"
          style={{
            left: layout.preview.x,
            top: layout.preview.y,
            width: layout.preview.width,
            height: layout.preview.height,
          }}
        >
          空组件（双击进入编辑添加内部元件）
        </div>
      )}
    </>
  )
}
