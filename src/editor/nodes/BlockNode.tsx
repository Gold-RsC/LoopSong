import { useMemo, type CSSProperties } from 'react'
import { Handle, Position, type Node, type NodeProps } from '@xyflow/react'
import { getBlockCategory, type ParamField } from '../../blocks/catalog'
import {
  COMPONENT_INPUT_TYPE,
  COMPONENT_OUTPUT_TYPE,
  getDefinitionForBlock,
} from '../../components/definitions'
import { useEngineStore } from '../../store/engineStore'
import { currentGraphOf, useProjectStore } from '../../store/projectStore'

export type BlockFlowNode = Node<{ blockId: string; connecting?: boolean }, 'block'>

const SHORT_LABELS: Record<string, string> = {
  kp: 'Kp',
  ki: 'Ki',
  kd: 'Kd',
  kr: 'Kr',
  tf: 'Tf',
  f0: 'f0',
  wc: 'wc',
  k: 'K',
  tau: 'τ',
  l: 'L',
  c: 'C',
  r: 'R',
  vdc: 'Vdc',
  min: 'min',
  max: 'max',
  initial: '初值',
  noiseVariance: 'σ²',
  noiseSeed: 'seed',
  amplitude: 'A',
  frequency: 'f',
  phase: 'φ',
  offset: '偏置',
  softStart: '软启',
  waveform: '波形',
  timeWindow: '窗口',
  signs: '符号',
  d: 'D',
}

function formatNumber(value: number): string {
  if (!Number.isFinite(value)) {
    return '—'
  }
  if (value === 0) {
    return '0'
  }
  const magnitude = Math.abs(value)
  if (magnitude >= 10000 || magnitude < 0.001) {
    return value.toExponential(2)
  }
  return String(Number(value.toPrecision(4)))
}

function formatParamValue(field: ParamField, value: unknown): string {
  if (field.kind === 'select' && typeof value === 'string') {
    return field.options.find((option) => option.value === value)?.label ?? value
  }
  if (field.kind === 'boolean') {
    return value ? '开' : '关'
  }
  if (Array.isArray(value)) {
    return value
      .map((item) => (typeof item === 'number' ? formatNumber(item) : String(item)))
      .join(',')
  }
  if (typeof value === 'number') {
    return formatNumber(value)
  }
  if (typeof value === 'string') {
    return value.length > 0 ? value : '—'
  }
  return '—'
}

export default function BlockNode({ id, selected, data }: NodeProps<BlockFlowNode>) {
  const project = useProjectStore((state) => state.project)
  const editStack = useProjectStore((state) => state.editStack)
  const graph = useMemo(() => currentGraphOf(project, editStack), [editStack, project])
  const block = graph.blocks.find((candidate) => candidate.id === id)
  const connectedPortKey = useMemo(
    () =>
      graph.connections
        .filter((connection) => connection.to.blockId === id)
        .map((connection) => connection.to.port)
        .sort()
        .join('|'),
    [graph.connections, id],
  )
  const issueLevel = useEngineStore((state) => {
    let level: 'error' | 'warning' | null = null
    for (const issue of state.issues) {
      if (issue.blockId !== id) {
        continue
      }
      if (issue.severity === 'error') {
        return 'error'
      }
      level = 'warning'
    }
    return level
  })
  const liveParams = useEngineStore((state) => state.status.liveParams[id])
  const running = useEngineStore((state) => state.status.running)
  const startConnection = useProjectStore((state) => state.startConnection)
  const enterComponent = useProjectStore((state) => state.enterComponent)

  if (!block) {
    return null
  }

  const definition = getDefinitionForBlock(block, project.components)
  if (!definition) {
    return null
  }

  const category = getBlockCategory(definition.category)
  const style = { '--node-color': category.color } as CSSProperties
  const connectedPorts = new Set(connectedPortKey ? connectedPortKey.split('|') : [])
  const nodeFields = (definition.nodeFields ?? [])
    .map((key) => ({ key, field: definition.fields.find((candidate) => candidate.key === key) }))
    .filter((entry): entry is { key: string; field: ParamField } => Boolean(entry.field))

  return (
    <div
      className={`flow-node${selected ? ' flow-node-selected' : ''}${
        data.connecting ? ' flow-node-connecting' : ''
      }${issueLevel ? ` flow-node-${issueLevel}` : ''}`}
      style={style}
      data-testid="block-node"
      data-block-id={block.id}
      data-block-type={block.type}
    >
      <header className="flow-node-header">
        <span className="flow-node-dot" aria-hidden="true" />
        <span
          className={`flow-node-title${block.type === 'component' ? ' flow-node-title-open' : ''}`}
          title={block.type === 'component' ? '点击进入组件编辑' : block.name}
          onClick={(event) => {
            if (block.type !== 'component') {
              return
            }
            event.stopPropagation()
            const componentId =
              typeof block.params.componentId === 'string' ? block.params.componentId : ''
            if (componentId) {
              enterComponent(componentId)
            }
          }}
        >
          {block.name}
        </span>
        {issueLevel && (
          <span
            className={`flow-node-issue flow-node-issue-${issueLevel}`}
            title={issueLevel === 'error' ? '存在校验错误' : '存在校验警告'}
          >
            !
          </span>
        )}
        <span className="flow-node-type">{definition.label}</span>
      </header>

      <div className="flow-node-body">
        {definition.inputs.map((port) => {
          if (block.type === COMPONENT_INPUT_TYPE) {
            return null
          }
          const missing = !port.optional && !connectedPorts.has(port.id)
          const paramKey = definition.inputParamMap?.[port.id]
          const paramField = paramKey
            ? definition.fields.find((field) => field.key === paramKey)
            : undefined
          const connectedParam = Boolean(paramKey && connectedPorts.has(port.id))
          const liveValue =
            connectedParam && paramKey && liveParams && paramKey in liveParams
              ? liveParams[paramKey]
              : undefined
          const displayValue = paramKey ? (liveValue ?? block.params[paramKey]) : undefined
          return (
            <div
              className={`flow-port flow-port-input${paramField ? ' flow-port-has-param' : ''}`}
              key={`in-${port.id}`}
            >
              <Handle
                className="flow-handle"
                type="target"
                position={Position.Left}
                id={port.id}
                isConnectable
              />
              <span className="flow-port-label">{port.label}</span>
              {missing && <span className="flow-port-required" title="必需输入未连接" />}
              {paramField ? (
                <span
                  className={`flow-port-param${connectedParam ? ' flow-port-param-connected' : ''}${
                    liveValue !== undefined ? ' flow-port-param-live' : ''
                  }`}
                  title={
                    connectedParam
                      ? liveValue !== undefined
                        ? '当前跟随连接输入更新'
                        : '参数端口已连接：首次触发使用设定值作为初值'
                      : '可直接设定；连接后以设定值为初值'
                  }
                >
                  {formatParamValue(paramField, displayValue)}
                  {paramField.kind === 'number' && paramField.unit && <em>{paramField.unit}</em>}
                </span>
              ) : (
                port.unit && <span className="flow-port-unit">{port.unit}</span>
              )}
            </div>
          )
        })}

        {definition.outputs.map((port) =>
          block.type === COMPONENT_OUTPUT_TYPE ? null : (
            <div className="flow-port flow-port-output" key={`out-${port.id}`}>
              {port.unit && <span className="flow-port-unit">{port.unit}</span>}
              <span className="flow-port-label">{port.label}</span>
              <Handle
                className="flow-handle"
                type="source"
                position={Position.Right}
                id={port.id}
                isConnectable
                onClick={(event) => {
                  event.stopPropagation()
                  if (!running) {
                    startConnection(id, port.id)
                  }
                }}
              />
            </div>
          ),
        )}
      </div>

      {nodeFields.length > 0 && (
        <div className="flow-node-params">
          {nodeFields.map(({ key, field }) => {
            const connectedInput = connectedPorts.has(key)
            const liveValue =
              connectedInput && liveParams && key in liveParams ? liveParams[key] : undefined
            const value = liveValue ?? block.params[key]
            return (
              <span
                className={`flow-node-param${connectedInput ? ' flow-node-param-connected' : ''}${
                  liveValue !== undefined ? ' flow-node-param-live' : ''
                }`}
                key={key}
                title={
                  connectedInput
                    ? liveValue !== undefined
                      ? '当前跟随连接输入更新'
                      : '参数端口已连接：首次触发使用设定值作为初值，随后跟随输入'
                    : undefined
                }
              >
                <span className="flow-node-param-key">{SHORT_LABELS[key] ?? field.label}</span>
                <span className="flow-node-param-value">
                  {formatParamValue(field, value)}
                  {field.kind === 'number' && field.unit && (
                    <em className="flow-node-param-unit">{field.unit}</em>
                  )}
                </span>
              </span>
            )
          })}
        </div>
      )}
    </div>
  )
}
