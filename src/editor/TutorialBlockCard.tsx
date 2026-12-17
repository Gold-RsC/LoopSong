import type {
  CSSProperties,
  MouseEvent as ReactMouseEvent,
  PointerEvent as ReactPointerEvent,
} from 'react'
import {
  getBlockCategory,
  isForcedConstexprType,
  PROBE_BLOCK_TYPE,
  type ParamField,
} from '../blocks/catalog'
import {
  COMPONENT_INPUT_TYPE,
  COMPONENT_OUTPUT_TYPE,
  getDefinitionForBlock,
} from '../components/definitions'
import { inferSignalTypes } from '../components/signalTypes'
import type { ProbeReading } from '../engine/types'
import { FUNCTION_CALL_BLOCK_TYPE } from '../functions/functionCall'
import type {
  BlockInstance,
  ComponentDefinition,
  Connection,
  FunctionModuleDefinition,
} from '../schema/project'

/**
 * 新手教程里的真实外观节点卡片：
 * - 与 Canvas 的 BlockNode 共用同一套 `flow-node` / `flow-port` 样式、
 *   同一份 blockDefinitions 与 getDefinitionForBlock / inferSignalTypes 推导；
 * - 用 `tv-port-handle` 代替 React Flow Handle，位置、形状、颜色与真实端口一致；
 * - 只用于教程演示，节点 id 统一带 `demo-` 前缀，不会和真实画布节点混用。
 */
export interface TutorialBlockCardProps {
  block: BlockInstance
  blocks: BlockInstance[]
  connections: Connection[]
  components?: ComponentDefinition[]
  functionModules?: FunctionModuleDefinition[]
  feedbackInputs?: { portId: string; kind: 'auto' | 'explicit' }[]
  frozen?: boolean
  selected?: boolean
  probeReading?: ProbeReading | null
  onOutputPointerDown?: (
    blockId: string,
    portId: string,
    event: ReactPointerEvent<HTMLSpanElement>,
  ) => void
  onClick?: (event: ReactMouseEvent<HTMLDivElement>) => void
  onResetProbe?: () => void
  className?: string
  style?: CSSProperties
  hintParts?: string[]
}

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
  amplitude: 'A',
  frequency: 'f',
  phase: 'φ',
  offset: '偏置',
  softStart: '软启',
  waveform: '波形',
  timeWindow: '窗口',
  signs: '符号',
  method: '算法',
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

function formatProbeValue(value: number, decimals: number): string {
  if (Number.isNaN(value)) {
    return 'NaN'
  }
  if (!Number.isFinite(value)) {
    return value > 0 ? '+∞' : '−∞'
  }
  const normalized = Object.is(value, -0) ? 0 : value
  const places = Math.min(6, Math.max(0, Math.round(decimals)))
  const magnitude = Math.abs(normalized)
  if (magnitude !== 0 && (magnitude >= 1e6 || magnitude < 1e-4)) {
    return normalized.toExponential(Math.min(3, places))
  }
  return normalized.toFixed(places)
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

export default function TutorialBlockCard({
  block,
  blocks,
  connections,
  components = [],
  functionModules = [],
  feedbackInputs = [],
  frozen = false,
  selected = false,
  probeReading = null,
  onOutputPointerDown,
  onClick,
  onResetProbe,
  className = '',
  style,
  hintParts,
}: TutorialBlockCardProps) {
  const hasTriggerConnection = connections.some(
    (connection) => connection.to.blockId === block.id && connection.to.port === '__trigger',
  )
  const definition = getDefinitionForBlock(block, components, functionModules, {
    includeDone: hasTriggerConnection,
  })
  if (!definition) {
    return null
  }
  const signalTypes = inferSignalTypes(blocks, connections, components, undefined, functionModules)
  const category = getBlockCategory(definition.category)
  const nodeStyle = { '--node-color': category.color, ...style } as CSSProperties
  const constexpr = isForcedConstexprType(block.type) || block.constexpr === true
  const connectedPorts = new Set(
    connections.filter((connection) => connection.to.blockId === block.id).map((c) => c.to.port),
  )
  const incomingSources = new Map(
    connections
      .filter((connection) => connection.to.blockId === block.id)
      .map((connection) => [connection.to.port, connection.from] as const),
  )
  const isGetter = definition.isGetter === true
  const isFunctionCall = block.type === FUNCTION_CALL_BLOCK_TYPE
  const instanceId =
    typeof block.params.instanceId === 'string' && block.params.instanceId.trim() !== ''
      ? block.params.instanceId
      : 'default'
  const feedbackByPort = new Map(feedbackInputs.map((entry) => [entry.portId, entry.kind] as const))
  const nodeFields = (definition.nodeFields ?? [])
    .map((key) => ({ key, field: definition.fields.find((candidate) => candidate.key === key) }))
    .filter((entry): entry is { key: string; field: ParamField } => Boolean(entry.field))

  const isProbe = block.type === PROBE_BLOCK_TYPE
  const probeSource = isProbe ? incomingSources.get('u') : undefined
  const probeSourceKind = probeSource
    ? signalTypes.get(`${probeSource.blockId}:${probeSource.port}`)
    : undefined
  const probeIsLogic = probeSourceKind === 'bool' || probeSourceKind === 'trigger'
  const probeDecimals =
    typeof block.params.decimals === 'number' && Number.isFinite(block.params.decimals)
      ? block.params.decimals
      : 3
  const probeInvalid = Boolean(probeReading && !Number.isFinite(probeReading.value))
  const probeValueText = !probeReading
    ? '—'
    : probeIsLogic && Number.isFinite(probeReading.value)
      ? probeReading.value >= 0.5
        ? '高'
        : '低'
      : formatProbeValue(probeReading.value, probeDecimals)
  const probeStatText = (value: number | undefined): string =>
    value === undefined ? '—' : formatProbeValue(value, probeDecimals)

  return (
    <div
      className={`flow-node tutorial-block-card${block.type === 'component' ? ' flow-node-component' : ''}${isProbe ? ' flow-node-probe' : ''}${
        isGetter ? ' flow-node-getter' : ''
      }${constexpr ? ' flow-node-constexpr' : ''}${selected ? ' flow-node-selected' : ''}${
        hasTriggerConnection ? ' flow-node-has-trigger' : ''
      }${frozen ? ' flow-node-frozen' : ''}${className ? ` ${className}` : ''}`}
      style={nodeStyle}
      data-block-id={block.id}
      data-block-type={block.type}
      data-hint-parts={hintParts?.join(' ')}
      onClick={onClick}
    >
      {constexpr && (
        <span
          className="flow-node-constexpr-badge"
          title="constexpr：启动时求值一次，输出保持为常数"
        >
          constexpr
        </span>
      )}
      <header className="flow-node-header">
        <span className="flow-node-dot" aria-hidden="true" />
        <span className="flow-node-title" title={block.name}>
          {block.name}
        </span>
        {isFunctionCall && (
          <span className="flow-node-instance" title={`对象实例 id：${instanceId}`}>
            #{instanceId}
          </span>
        )}
        {isGetter && (
          <span
            className="flow-node-special-badge"
            title="特殊固定钩子 getter：只读返回内部状态快照，不改变实例状态；在属性面板勾选要输出的字段"
          >
            getter
          </span>
        )}
        {frozen && (
          <span
            className="flow-node-frozen-badge"
            title="触发为低：当前 tick 不执行、不读取输入数据；数据与 bool 输出保持，触发输出（含 __done）清零"
          >
            冻结 · 不读取
          </span>
        )}
        {definition.label !== block.name && (
          <span className="flow-node-type" title={definition.label}>
            {definition.label}
          </span>
        )}
      </header>

      {isProbe && (
        <div
          className={`probe-readout${probeIsLogic ? ` probe-readout-${probeSourceKind}` : ''}${
            probeInvalid ? ' is-invalid' : ''
          }`}
        >
          <div className="probe-main">
            <span
              className="probe-value"
              title={probeReading ? `原始值：${probeReading.value}` : '等待仿真采样'}
            >
              {probeValueText}
            </span>
            <button
              type="button"
              className="probe-reset-btn"
              title="归零：清空当前读数与最小 / 最大 / 平均 / RMS 统计，重新开始测量"
              onPointerDown={(event) => event.stopPropagation()}
              onClick={(event) => {
                event.stopPropagation()
                onResetProbe?.()
              }}
            >
              归零
            </button>
          </div>
          <div className="probe-stats">
            <span>最小 {probeStatText(probeReading?.min)}</span>
            <span>最大 {probeStatText(probeReading?.max)}</span>
            <span>平均 {probeStatText(probeReading?.average)}</span>
            <span>RMS {probeStatText(probeReading?.rms)}</span>
          </div>
        </div>
      )}

      <div className="flow-node-body">
        {definition.inputs.map((port, portIndex) => {
          if (block.type === COMPONENT_INPUT_TYPE) {
            return null
          }
          const connected = connectedPorts.has(port.id)
          const sumSigns =
            definition.type === 'sum' && Array.isArray(block.params.signs)
              ? block.params.signs
              : definition.type === 'sum' && Array.isArray(definition.defaultParams.signs)
                ? definition.defaultParams.signs
                : null
          const coefficient =
            sumSigns !== null && port.id !== '__trigger'
              ? typeof sumSigns[portIndex] === 'number' && Number.isFinite(sumSigns[portIndex])
                ? sumSigns[portIndex]
                : 1
              : undefined
          const explicitMap = block.inputValues
          const rawValue =
            explicitMap && Object.prototype.hasOwnProperty.call(explicitMap, port.id)
              ? explicitMap[port.id]
              : undefined
          const fallbackValue =
            port.id !== '__trigger' &&
            !connected &&
            typeof rawValue === 'number' &&
            Number.isFinite(rawValue)
              ? rawValue
              : undefined
          const missing = !port.optional && !connected && fallbackValue === undefined
          const source = incomingSources.get(port.id)
          const sourceKind = source
            ? signalTypes.get(`${source.blockId}:${source.port}`)
            : undefined
          const inputKind =
            port.kind ??
            (port.id === '__trigger' ? 'trigger' : undefined) ??
            (sourceKind && sourceKind !== 'number' ? sourceKind : undefined)
          const feedbackKind = feedbackByPort.get(port.id)
          return (
            <div
              className={`flow-port flow-port-input flow-port-${inputKind ?? 'number'}${
                fallbackValue !== undefined ? ' flow-port-has-param' : ''
              }${fallbackValue !== undefined ? ' flow-port-constant-active' : ''}`}
              key={`in-${port.id}`}
            >
              <span
                className={`tv-port-handle tv-port-handle-left tv-port-handle-${inputKind ?? 'number'}`}
                data-handle-port={port.id}
                data-handle-side="input"
                aria-hidden="true"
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
              {coefficient !== undefined && (
                <span className="flow-port-coef" title="比例系数">
                  ×{formatNumber(coefficient)}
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
                  {formatNumber(fallbackValue)}
                  {port.unit && <em>{port.unit}</em>}
                </span>
              ) : (
                port.unit && <span className="flow-port-unit">{port.unit}</span>
              )}
            </div>
          )
        })}

        {definition.outputs.map((port) => {
          if (block.type === COMPONENT_OUTPUT_TYPE) {
            return null
          }
          const signalType = signalTypes.get(`${block.id}:${port.id}`) ?? 'number'
          const isDonePort = port.id === '__done'
          return (
            <div
              className={`flow-port flow-port-output flow-port-${signalType}${
                isDonePort ? ' flow-port-system-done' : ''
              }`}
              key={`out-${port.id}`}
            >
              {port.unit && <span className="flow-port-unit">{port.unit}</span>}
              <span className="flow-port-label">{port.label}</span>
              <span
                className={`tv-port-handle tv-port-handle-right tv-port-handle-${signalType}`}
                data-handle-port={port.id}
                data-handle-side="output"
                aria-hidden="true"
                onPointerDown={(event) => {
                  if (onOutputPointerDown) {
                    event.stopPropagation()
                    onOutputPointerDown(block.id, port.id, event)
                  }
                }}
              />
            </div>
          )
        })}
      </div>

      {nodeFields.length > 0 && (
        <div className="flow-node-params">
          {nodeFields.map(({ key, field }) => {
            const value = block.params[key] ?? definition.defaultParams[key]
            return (
              <span className={`flow-node-param`} key={key}>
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
