import { useMemo, type CSSProperties } from 'react'
import { Handle, Position, type Node, type NodeProps } from '@xyflow/react'
import {
  getBlockCategory,
  isForcedConstexprType,
  PROBE_BLOCK_TYPE,
  type ParamField,
} from '../../blocks/catalog'
import {
  COMPONENT_INPUT_TYPE,
  COMPONENT_OUTPUT_TYPE,
  COMPONENT_TRIGGER_PORT_ID,
  findComponentDefinition,
  getDefinitionForBlock,
  isComponentInterfaceType,
  resolveBindings,
} from '../../components/definitions'
import { inferSignalTypes } from '../../components/signalTypes'
import { resetProbeReading } from '../../engine/client'
import { FUNCTION_CALL_BLOCK_TYPE } from '../../functions/functionCall'
import { useEngineStore } from '../../store/engineStore'
import { useProjectStore } from '../../store/projectStore'
import { computeComponentFrameLayout } from '../../layout/componentFrame'
import { isFlatModeEnabled } from '../../schema/project'
import {
  isOrderableBlockType,
  ORDER_SOURCE_HANDLE,
  ORDER_TARGET_HANDLE,
} from '../../schema/orderPolicy'
import type { FeedbackInput } from '../feedbackEdges'
import { resolveScopedBlock } from '../scopedGraph'
import ComponentFlatView from './ComponentFlatView'

export type BlockFlowNode = Node<
  {
    blockId: string
    connecting?: boolean
    feedbackInputs?: FeedbackInput[]
    frozen?: boolean
    scopeColor?: string
    showOrderLayer?: boolean
    drag?: { offsetX: number; offsetY: number; minX: number; minY: number }
  },
  'block'
>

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

export default function BlockNode({ id, selected, data }: NodeProps<BlockFlowNode>) {
  const project = useProjectStore((state) => state.project)
  const editStack = useProjectStore((state) => state.editStack)
  const scoped = useMemo(() => resolveScopedBlock(project, editStack, id), [editStack, id, project])
  const graph = useMemo(
    () =>
      scoped?.graph ?? {
        blocks: [],
        connections: [],
        component: null,
      },
    [scoped],
  )
  const declaredInputKinds = useMemo(
    () =>
      graph.component
        ? new Map(graph.component.inputs.map((port) => [port.id, port.kind ?? ('number' as const)]))
        : undefined,
    [graph.component],
  )
  const signalTypes = useMemo(
    () =>
      inferSignalTypes(
        graph.blocks,
        graph.connections,
        project.components,
        declaredInputKinds,
        project.functionModules ?? [],
      ),
    [
      declaredInputKinds,
      graph.blocks,
      graph.connections,
      project.components,
      project.functionModules,
    ],
  )
  const block = scoped?.block
  const localId = block?.id ?? id
  const connectedPortKey = useMemo(
    () =>
      graph.connections
        .filter((connection) => connection.to.blockId === localId)
        .map((connection) => connection.to.port)
        .sort()
        .join('|'),
    [graph.connections, localId],
  )
  const incomingSources = useMemo(() => {
    const sources = new Map<string, { blockId: string; port: string }>()
    for (const connection of graph.connections) {
      if (connection.to.blockId === localId) {
        sources.set(connection.to.port, connection.from)
      }
    }
    return sources
  }, [graph.connections, localId])
  const validationIssueLevel = useEngineStore((state) => {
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
  // 组件内部块的运行时错误 id 带实例前缀，外层组件节点据此一起标红。
  const runtimeErrorHere = useEngineStore((state) => {
    const errorBlockId = state.status.errorIssue?.blockId
    return Boolean(errorBlockId && (errorBlockId === id || errorBlockId.startsWith(`${id}::`)))
  })
  const issueLevel = runtimeErrorHere ? 'error' : validationIssueLevel
  const liveParams = useEngineStore((state) => state.status.liveParams[id])
  const probeReading = useEngineStore((state) => state.status.probeReadings[id])
  const debugStep = useEngineStore((state) => state.status.debugStep)
  const debugOutputs = useEngineStore((state) => state.status.debugOutputs)
  const running = useEngineStore((state) => state.status.running)
  const startConnection = useProjectStore((state) => state.startConnection)

  let debugValues: Record<string, number> | undefined
  if (debugStep) {
    if (editStack.length > 0) {
      // 组件编辑器内：运行时块 id 带 "实例id::" 前缀，优先按内部块 id 后缀匹配。
      const suffix = `::${id}`
      if (
        debugStep.blockId.endsWith(suffix) &&
        Object.prototype.hasOwnProperty.call(debugOutputs, debugStep.blockId)
      ) {
        debugValues = debugOutputs[debugStep.blockId]
      } else {
        const matchedKey = Object.keys(debugOutputs).find((candidate) => candidate.endsWith(suffix))
        debugValues = matchedKey ? debugOutputs[matchedKey] : undefined
      }
    }
    if (!debugValues && Object.prototype.hasOwnProperty.call(debugOutputs, id)) {
      debugValues = debugOutputs[id]
    }
  }

  if (!block) {
    return null
  }

  const hasTriggerConnection = graph.connections.some(
    (connection) =>
      connection.to.blockId === localId && connection.to.port === COMPONENT_TRIGGER_PORT_ID,
  )
  const definition = getDefinitionForBlock(
    block,
    project.components,
    project.functionModules ?? [],
    { includeDone: hasTriggerConnection },
  )
  if (!definition) {
    return null
  }

  const component =
    block.type === 'component'
      ? findComponentDefinition(
          project.components,
          typeof block.params.componentId === 'string' ? block.params.componentId : undefined,
        )
      : undefined
  const flatView = Boolean(component && isFlatModeEnabled(project))
  const flatLayout =
    flatView && component
      ? computeComponentFrameLayout(component, {
          components: project.components,
          functionModules: project.functionModules ?? [],
          includeDone: hasTriggerConnection,
        })
      : null
  const category = getBlockCategory(definition.category)
  const nodeColor = isComponentInterfaceType(definition.type)
    ? getBlockCategory('source').color
    : category.color
  const style = {
    '--node-color': nodeColor,
    ...(flatLayout ? { width: flatLayout.width, height: flatLayout.height } : {}),
  } as CSSProperties
  const constexpr = isForcedConstexprType(block.type) || block.constexpr === true
  const connectedPorts = new Set(connectedPortKey ? connectedPortKey.split('|') : [])
  const isGetter = definition.isGetter === true
  const feedbackInputs = new Map(
    (data.feedbackInputs ?? []).map((entry) => [entry.portId, entry.kind]),
  )
  const nodeFields = (definition.nodeFields ?? [])
    .map((key) => ({ key, field: definition.fields.find((candidate) => candidate.key === key) }))
    .filter((entry): entry is { key: string; field: ParamField } => Boolean(entry.field))
  const displayParams = scoped?.parentParams
    ? resolveBindings(block?.params ?? {}, scoped.parentParams)
    : (block?.params ?? {})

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
      className={`flow-node${block.type === 'component' ? ' flow-node-component' : ''}${
        flatView ? ' flow-node-flat' : ''
      }${
        isProbe ? ' flow-node-probe' : ''
      }${isGetter ? ' flow-node-getter' : ''}${constexpr ? ' flow-node-constexpr' : ''}${
        selected ? ' flow-node-selected' : ''
      }${data.connecting ? ' flow-node-connecting' : ''}${
        hasTriggerConnection ? ' flow-node-has-trigger' : ''
      }${data.frozen ? ' flow-node-frozen' : ''}${issueLevel ? ` flow-node-${issueLevel}` : ''}`}
      style={style}
      data-testid="block-node"
      data-block-id={id}
      data-block-type={block.type}
      data-getter={isGetter ? 'true' : undefined}
      data-constexpr={constexpr ? 'true' : undefined}
    >
      {data.scopeColor && (
        <span
          className="flow-node-scope-bar"
          style={{ background: data.scopeColor }}
          aria-hidden="true"
        />
      )}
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
        <span
          className="flow-node-title"
          title={
            block.type === 'component'
              ? '双击组件进入编辑'
              : block.type === FUNCTION_CALL_BLOCK_TYPE
                ? '双击编辑函数对象'
                : block.name
          }
        >
          {block.name}
        </span>
        {block.type === FUNCTION_CALL_BLOCK_TYPE && (
          <span
            className="flow-node-instance"
            title={`对象实例 id：${
              typeof block.params.instanceId === 'string' && block.params.instanceId.trim() !== ''
                ? block.params.instanceId
                : 'default'
            }`}
          >
            #
            {typeof block.params.instanceId === 'string' && block.params.instanceId.trim() !== ''
              ? block.params.instanceId
              : 'default'}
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
        {issueLevel && (
          <span
            className={`flow-node-issue flow-node-issue-${issueLevel}`}
            title={issueLevel === 'error' ? '存在校验错误' : '存在校验警告'}
          >
            !
          </span>
        )}
        {data.frozen && (
          <span
            className="flow-node-frozen-badge"
            title="触发为 0：当前 tick 跳过执行、不读取输入；数据与 bool 输出保持，触发输出（含 __done）清零"
          >
            跳过 · 不读取
          </span>
        )}
        {definition.label !== block.name && (
          <span className="flow-node-type" title={definition.label}>
            {definition.label}
          </span>
        )}
        {flatView && (
          <span
            className="flow-node-flat-badge"
            title="组件以扁平模式展开显示内部图；双击进入组件编辑"
          >
            扁平
          </span>
        )}
      </header>

      {flatView && component && flatLayout ? (
        <ComponentFlatView
          component={component}
          instanceBlock={block}
          layout={flatLayout}
          definition={definition}
          connectedPorts={connectedPorts}
          incomingSources={incomingSources}
          signalTypes={signalTypes}
          feedbackInputs={feedbackInputs}
          debugValues={debugValues}
          onSourcePortClick={(portId) => {
            if (!running) {
              startConnection(id, portId)
            }
          }}
        />
      ) : (
        <>
          {isProbe && (
            <div
              className={`probe-readout${probeIsLogic ? ` probe-readout-${probeSourceKind}` : ''}${
                probeInvalid ? ' is-invalid' : ''
              }`}
              data-testid="probe-readout"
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
                  onMouseDown={(event) => event.stopPropagation()}
                  onClick={(event) => {
                    event.stopPropagation()
                    void resetProbeReading(block.id)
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
                sumSigns !== null && port.id !== COMPONENT_TRIGGER_PORT_ID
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
                port.id !== COMPONENT_TRIGGER_PORT_ID &&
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
                (port.id === COMPONENT_TRIGGER_PORT_ID ? 'trigger' : undefined) ??
                (sourceKind && sourceKind !== 'number' ? sourceKind : undefined)
              const feedbackKind = feedbackInputs.get(port.id)
              return (
                <div
                  className={`flow-port flow-port-input flow-port-${inputKind ?? 'number'}${
                    fallbackValue !== undefined ? ' flow-port-has-param' : ''
                  }${fallbackValue !== undefined ? ' flow-port-constant-active' : ''}`}
                  key={`in-${port.id}`}
                  title={
                    inputKind === 'trigger'
                      ? '触发：脉冲或逻辑电平；有效时执行，为 0 时跳过且不读取输入'
                      : inputKind === 'bool'
                        ? '布尔输入：逻辑 0 / 1'
                        : undefined
                  }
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
              const debugValue =
                debugStep &&
                debugValues &&
                Object.prototype.hasOwnProperty.call(debugValues, port.id)
                  ? debugValues[port.id]
                  : undefined
              return (
                <div
                  className={`flow-port flow-port-output flow-port-${signalType}${
                    isDonePort ? ' flow-port-system-done' : ''
                  }`}
                  key={`out-${port.id}`}
                  title={
                    isDonePort
                      ? '触发完成输出 __done：本 tick 实际执行时有效，冻结时无效；连接下游触发 __trigger 可延续触发作用域'
                      : signalType === 'trigger'
                        ? '触发输出：由触发源或触发方法产生，可连接到下游触发或 __trigger'
                        : signalType === 'bool'
                          ? '布尔信号：由逻辑运算、保 0/1 的运算或函数接口声明'
                          : undefined
                  }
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
                      {formatNumber(debugValue)}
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
                      if (!running) {
                        startConnection(id, port.id)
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
                const connectedInput = connectedPorts.has(key)
                const liveValue =
                  connectedInput && liveParams && key in liveParams ? liveParams[key] : undefined
                const value = liveValue ?? displayParams[key] ?? definition.defaultParams[key]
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
                          : '参数端口已连接，当前使用输入信号'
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
        </>
      )}
      {data.showOrderLayer && isOrderableBlockType(block.type) && (
        <>
          <Handle
            className="flow-order-handle flow-order-handle-in"
            type="target"
            position={Position.Left}
            id={ORDER_TARGET_HANDLE}
            isConnectable
            title="顺序输入：只控制执行先后，不传数据、不触发"
          />
          <Handle
            className="flow-order-handle flow-order-handle-out"
            type="source"
            position={Position.Right}
            id={ORDER_SOURCE_HANDLE}
            isConnectable
            title="顺序输出：拖到另一节点的顺序输入，只控制执行先后，不传数据、不触发"
            onClick={(event) => {
              event.stopPropagation()
              if (!running) {
                startConnection(id, ORDER_SOURCE_HANDLE)
              }
            }}
          />
        </>
      )}
    </div>
  )
}
