import { useMemo, useState, type ReactNode } from 'react'
import {
  getBlockCategory,
  isForcedConstexprType,
  PROBE_BLOCK_TYPE,
  resolveParams,
  type ParamField,
} from '../blocks/catalog'
import {
  COMPONENT_BLOCK_TYPE,
  COMPONENT_INPUT_TYPE,
  COMPONENT_OUTPUT_TYPE,
  COMPONENT_PARAM_TYPE,
  COMPONENT_TRIGGER_PORT_ID,
  getDefinitionForBlock,
  isComponentInterfaceType,
  isParamBinding,
} from '../components/definitions'
import { checkConstexprMark } from '../engine/constexpr'
import {
  FUNCTION_CALL_BLOCK_TYPE,
  getterReadableFields,
  resolveFunctionCall,
} from '../functions/functionCall'
import type { ComponentParam } from '../schema/project'
import { checkOrderEdgeCandidate, isOrderableBlockType } from '../schema/orderPolicy'
import { updateEngineInputValues, updateEngineParams } from '../engine/client'
import { useEngineStore } from '../store/engineStore'
import { currentGraphOf, useProjectStore } from '../store/projectStore'
import {
  makeScopedId,
  parseScopedId,
  resolveScopedBlock,
  resolveScopedConnection,
  resolveScopedOrderEdge,
} from './scopedGraph'
import { useUiStore } from '../store/uiStore'

interface NumberInputProps {
  value: number
  disabled?: boolean
  min?: number
  max?: number
  step?: number
  ariaLabel?: string
  onCommit: (value: number) => void
  onFocus?: () => void
  onBlur?: () => void
}

function NumberInput({
  value,
  disabled,
  min,
  max,
  step,
  ariaLabel,
  onCommit,
  onFocus,
  onBlur,
}: NumberInputProps) {
  const [focused, setFocused] = useState(false)
  const [draft, setDraft] = useState('')

  return (
    <input
      className="field-input"
      type="number"
      value={focused ? draft : String(value)}
      min={min}
      max={max}
      step={step}
      aria-label={ariaLabel}
      disabled={disabled}
      onKeyDown={(event) => {
        if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
          event.preventDefault()
        }
      }}
      onWheel={(event) => event.currentTarget.blur()}
      onFocus={() => {
        setFocused(true)
        setDraft(String(value))
        onFocus?.()
      }}
      onChange={(event) => {
        const raw = event.target.value
        setDraft(raw)
        const parsed = Number(raw)
        if (raw.trim() !== '' && Number.isFinite(parsed)) {
          onCommit(parsed)
        }
      }}
      onBlur={() => {
        setFocused(false)
        onBlur?.()
      }}
    />
  )
}

interface InputConstantInputProps {
  value: number | undefined
  disabled?: boolean
  kind?: 'number' | 'bool' | 'trigger'
  ariaLabel?: string
  onCommit: (value: number | null) => void
  onFocus?: () => void
  onBlur?: () => void
}

function InputConstantInput({
  value,
  disabled,
  kind = 'number',
  ariaLabel,
  onCommit,
  onFocus,
  onBlur,
}: InputConstantInputProps) {
  const [focused, setFocused] = useState(false)
  const [draft, setDraft] = useState('')
  const display = disabled || value === undefined ? '' : String(value)

  if (kind === 'bool' || kind === 'trigger') {
    return (
      <select
        className={`field-input input-constant-select${kind === 'bool' ? ' is-bool' : ' is-trigger'}`}
        value={disabled ? '' : value === undefined ? '' : String(value)}
        aria-label={ariaLabel}
        disabled={disabled}
        onFocus={onFocus}
        onBlur={onBlur}
        onChange={(event) => {
          const raw = event.target.value
          onCommit(raw === '' ? null : Number(raw))
        }}
      >
        <option value="">{disabled ? '已连接' : '未设置'}</option>
        <option value="0">0</option>
        <option value="1">1</option>
      </select>
    )
  }

  return (
    <input
      className="field-input"
      type="number"
      step="any"
      value={focused ? draft : display}
      aria-label={ariaLabel}
      placeholder={disabled ? '已连接' : '未设置'}
      disabled={disabled}
      onKeyDown={(event) => {
        if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
          event.preventDefault()
        }
      }}
      onWheel={(event) => event.currentTarget.blur()}
      onFocus={() => {
        setFocused(true)
        setDraft(display)
        onFocus?.()
      }}
      onChange={(event) => {
        const raw = event.target.value
        setDraft(raw)
        if (raw.trim() === '') {
          onCommit(null)
          return
        }
        const parsed = Number(raw)
        if (Number.isFinite(parsed)) {
          onCommit(parsed)
        }
      }}
      onBlur={() => {
        setFocused(false)
        onBlur?.()
      }}
    />
  )
}

interface JsonInputProps {
  value: unknown
  disabled?: boolean
  onCommit: (value: unknown) => void
  onFocus?: () => void
  onBlur?: () => void
}

function JsonInput({ value, disabled, onCommit, onFocus, onBlur }: JsonInputProps) {
  const [focused, setFocused] = useState(false)
  const [draft, setDraft] = useState('')
  const [error, setError] = useState<string | null>(null)

  return (
    <div className="field-json">
      <textarea
        className="field-textarea"
        value={focused ? draft : JSON.stringify(value)}
        rows={3}
        disabled={disabled}
        spellCheck={false}
        onFocus={() => {
          setFocused(true)
          setDraft(JSON.stringify(value))
          setError(null)
          onFocus?.()
        }}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={() => {
          setFocused(false)
          try {
            const parsed: unknown = JSON.parse(draft)
            setError(null)
            onCommit(parsed)
          } catch {
            setError('JSON 格式错误，尚未保存')
          }
          onBlur?.()
        }}
      />
      {error && <span className="field-error">{error}</span>}
    </div>
  )
}

interface ParamFieldEditorProps {
  field: ParamField
  value: unknown
  disabled: boolean
  componentParams?: ComponentParam[]
  boundParamId?: string | null
  onBind?: (key: string, paramId: string | null) => void
  onCommit: (key: string, value: unknown) => void
  onFocus: () => void
  onBlur: () => void
}

function ParamFieldEditor({
  field,
  value,
  disabled,
  componentParams,
  boundParamId,
  onBind,
  onCommit,
  onFocus,
  onBlur,
}: ParamFieldEditorProps) {
  const bindable =
    componentParams &&
    onBind &&
    (field.kind === 'number' ||
      field.kind === 'json' ||
      field.kind === 'text' ||
      field.kind === 'boolean')
  const boundParam = boundParamId
    ? componentParams?.find((param) => param.id === boundParamId)
    : undefined
  let control: ReactNode
  const numericValue =
    typeof value === 'number'
      ? value
      : typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))
        ? Number(value)
        : null

  if (field.kind === 'number' && numericValue !== null) {
    control = (
      <NumberInput
        value={numericValue}
        min={field.min}
        max={field.max}
        step={field.step}
        disabled={disabled}
        onCommit={(next) => onCommit(field.key, next)}
        onFocus={onFocus}
        onBlur={onBlur}
      />
    )
  } else if (field.kind === 'select' && typeof value === 'string') {
    control = (
      <select
        className="field-input"
        value={value}
        disabled={disabled}
        onChange={(event) => onCommit(field.key, event.target.value)}
      >
        {field.options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    )
  } else if (field.kind === 'boolean' && typeof value === 'boolean') {
    control = (
      <label className="field-checkbox">
        <input
          type="checkbox"
          checked={value}
          disabled={disabled}
          onChange={(event) => onCommit(field.key, event.target.checked)}
        />
        <span>{value ? '启用' : '关闭'}</span>
      </label>
    )
  } else if (field.kind === 'json') {
    control = (
      <JsonInput
        value={value}
        disabled={disabled}
        onCommit={(next) => onCommit(field.key, next)}
        onFocus={onFocus}
        onBlur={onBlur}
      />
    )
  } else {
    control = (
      <input
        className="field-input"
        type="text"
        value={typeof value === 'string' ? value : ''}
        disabled={disabled}
        onFocus={onFocus}
        onChange={(event) => onCommit(field.key, event.target.value)}
        onBlur={onBlur}
      />
    )
  }

  return (
    <label className="field-row">
      <span className="field-label">
        {field.label}
        {field.kind === 'number' && field.unit && <em className="field-unit"> {field.unit}</em>}
      </span>
      {bindable && (
        <span className="field-binding">
          <span>绑定</span>
          <select
            className="field-input field-binding-select"
            value={boundParamId ?? ''}
            disabled={disabled}
            aria-label={`${field.label} 绑定组件参数`}
            onChange={(event) => onBind?.(field.key, event.target.value || null)}
          >
            <option value="">不绑定</option>
            {componentParams
              .filter((param) =>
                field.kind === 'json' ? param.kind === 'json' : param.kind === field.kind,
              )
              .map((param) => (
                <option key={param.id} value={param.id}>
                  {param.label}
                </option>
              ))}
          </select>
        </span>
      )}
      <span className="field-control">
        {boundParam ? (
          <span className="field-bound-value">跟随组件参数「{boundParam.label}」</span>
        ) : (
          control
        )}
      </span>
      {field.help && <span className="field-help">{field.help}</span>}
    </label>
  )
}

interface InspectorProps {
  onCollapse?: () => void
}

function InspectorHeader({ count, onCollapse }: { count?: ReactNode; onCollapse?: () => void }) {
  return (
    <header className="panel-header">
      <h2>属性</h2>
      <span className="panel-header-actions">
        {count != null && <span className="panel-count">{count}</span>}
        {onCollapse && (
          <button
            type="button"
            className="panel-collapse-btn"
            aria-label="折叠属性面板"
            title="折叠属性面板"
            onClick={onCollapse}
          >
            <span aria-hidden="true">»</span>
          </button>
        )}
      </span>
    </header>
  )
}

export default function Inspector({ onCollapse }: InspectorProps) {
  const selectedBlockIds = useProjectStore((state) => state.selectedBlockIds)
  const selectedConnectionId = useProjectStore((state) => state.selectedConnectionId)
  const selectedOrderEdgeId = useProjectStore((state) => state.selectedOrderEdgeId)
  const project = useProjectStore((state) => state.project)
  const editStack = useProjectStore((state) => state.editStack)
  const graph = useMemo(() => currentGraphOf(project, editStack), [editStack, project])
  const selectedBlockId = selectedBlockIds.length === 1 ? selectedBlockIds[0] : null
  const [orderTargetId, setOrderTargetId] = useState('')
  const scopedBlock = useMemo(
    () => (selectedBlockId ? resolveScopedBlock(project, editStack, selectedBlockId) : undefined),
    [editStack, project, selectedBlockId],
  )
  const scopedConnection = useMemo(
    () =>
      selectedConnectionId
        ? resolveScopedConnection(project, editStack, selectedConnectionId)
        : undefined,
    [editStack, project, selectedConnectionId],
  )
  const scopedOrderEdge = useMemo(
    () =>
      selectedOrderEdgeId
        ? resolveScopedOrderEdge(project, editStack, selectedOrderEdgeId)
        : undefined,
    [editStack, project, selectedOrderEdgeId],
  )
  const blocks = scopedBlock?.graph.blocks ?? graph.blocks
  const connections = scopedBlock?.graph.connections ?? graph.connections
  const block = scopedBlock?.block
  const ownerBlockId = block ? (selectedBlockId ?? block.id) : ''
  const selectionGraph = scopedBlock?.graph ?? graph
  const updateBlockName = useProjectStore((state) => state.updateBlockName)
  const selectBlock = useProjectStore((state) => state.selectBlock)
  const updateBlockParams = useProjectStore((state) => state.updateBlockParams)
  const updateBlockInputValue = useProjectStore((state) => state.updateBlockInputValue)
  const updateFunctionInstanceInitArg = useProjectStore(
    (state) => state.updateFunctionInstanceInitArg,
  )
  const updateGetterOutputs = useProjectStore((state) => state.updateGetterOutputs)
  const updateBlockConstexpr = useProjectStore((state) => state.updateBlockConstexpr)
  const removeBlocks = useProjectStore((state) => state.removeBlocks)
  const removeConnections = useProjectStore((state) => state.removeConnections)
  const removeOrderEdges = useProjectStore((state) => state.removeOrderEdges)
  const addOrderEdge = useProjectStore((state) => state.addOrderEdge)
  const beginEdit = useProjectStore((state) => state.beginEdit)
  const endEdit = useProjectStore((state) => state.endEdit)
  const createComponentFromSelection = useProjectStore(
    (state) => state.createComponentFromSelection,
  )
  const enterComponent = useProjectStore((state) => state.enterComponent)
  const pushNotice = useUiStore((state) => state.pushNotice)
  const running = useEngineStore((state) => state.status.running)

  const connection = scopedConnection?.connection
  const edgeBlocks = scopedConnection?.graph.blocks ?? blocks
  const edgeSource = connection
    ? edgeBlocks.find((candidate) => candidate.id === connection.from.blockId)
    : undefined
  const edgeTarget = connection
    ? edgeBlocks.find((candidate) => candidate.id === connection.to.blockId)
    : undefined

  if (selectedBlockIds.length === 0 && selectedOrderEdgeId && scopedOrderEdge) {
    const orderEdge = scopedOrderEdge.orderEdge
    const orderGraph = scopedOrderEdge.graph
    const orderSource = orderGraph.blocks.find((candidate) => candidate.id === orderEdge.from)
    const orderTarget = orderGraph.blocks.find((candidate) => candidate.id === orderEdge.to)
    return (
      <aside className="panel inspector" aria-label="属性面板">
        <InspectorHeader count="顺序" onCollapse={onCollapse} />
        <div className="inspector-content">
          <div className="inspector-meta">
            <span className="cat-dot" style={{ background: '#94a3b8' }} aria-hidden="true" />
            <span className="inspector-type">已选中顺序约束</span>
            <span className="inspector-id" title={selectedOrderEdgeId}>
              {selectedOrderEdgeId}
            </span>
          </div>

          <div className="inspector-edge">
            <span className="inspector-edge-node">{orderSource?.name ?? orderEdge.from}</span>
            <span className="inspector-edge-arrow" aria-hidden="true">
              →
            </span>
            <span className="inspector-edge-node">{orderTarget?.name ?? orderEdge.to}</span>
          </div>
          <p className="field-help">
            顺序约束只影响同一 tick 内的调度先后，不传递数据、不占用触发端口、不改变触发作用域，也不会因为上游冻结而连带冻结下游。
          </p>

          <button
            className="btn btn-danger inspector-delete"
            type="button"
            disabled={running}
            onClick={() => removeOrderEdges([selectedOrderEdgeId])}
          >
            删除顺序约束
          </button>
          <p className="field-help">也可在选中顺序连线后按 Delete / Backspace 删除。</p>
          {running && <p className="inspector-running">运行中不可修改拓扑，请先暂停。</p>}
        </div>
      </aside>
    )
  }

  if (selectedBlockIds.length === 0 && connection) {
    return (
      <aside className="panel inspector" aria-label="属性面板">
        <InspectorHeader count="连线" onCollapse={onCollapse} />
        <div className="inspector-content">
          <div className="inspector-meta">
            <span className="cat-dot" style={{ background: 'var(--accent)' }} aria-hidden="true" />
            <span className="inspector-type">已选中连线</span>
            <span className="inspector-id" title={selectedConnectionId ?? connection.id}>
              {selectedConnectionId ?? connection.id}
            </span>
          </div>

          <div className="inspector-edge">
            <span className="inspector-edge-node">
              {edgeSource?.name ?? connection.from.blockId}
            </span>
            <span className="inspector-edge-port">.{connection.from.port}</span>
            <span className="inspector-edge-arrow" aria-hidden="true">
              →
            </span>
            <span className="inspector-edge-node">{edgeTarget?.name ?? connection.to.blockId}</span>
            <span className="inspector-edge-port">.{connection.to.port}</span>
          </div>

          <button
            className="btn btn-danger inspector-delete"
            type="button"
            disabled={running}
            onClick={() => removeConnections([selectedConnectionId ?? connection.id])}
          >
            删除连线
          </button>
          <p className="field-help">也可在选中连线后按 Delete / Backspace 删除。</p>
          {running && <p className="inspector-running">运行中不可修改拓扑，请先暂停。</p>}
        </div>
      </aside>
    )
  }

  if (selectedBlockIds.length > 1) {
    const selected = new Set(selectedBlockIds)
    const selectedBlocks = blocks.filter((candidate) => selected.has(candidate.id))
    return (
      <aside className="panel inspector" aria-label="属性面板">
        <InspectorHeader count={`${selectedBlocks.length} 个元件`} onCollapse={onCollapse} />
        <div className="inspector-content">
          <div className="inspector-meta">
            <span className="cat-dot" style={{ background: 'var(--accent)' }} aria-hidden="true" />
            <span className="inspector-type">多选</span>
            <span className="inspector-id">{selectedBlocks.length} 个元件</span>
          </div>
          <div className="inspector-selection-list">
            {selectedBlocks.slice(0, 12).map((selectedBlock) => (
              <span className="inspector-selection-item" key={selectedBlock.id}>
                {selectedBlock.name}
              </span>
            ))}
            {selectedBlocks.length > 12 && <span className="inspector-selection-item">…</span>}
          </div>
          <p className="field-help">可拖动多选元件，或按 Delete 删除全部选中元件。</p>
          <button
            className="btn btn-primary"
            type="button"
            disabled={running}
            onClick={() => {
              const result = createComponentFromSelection()
              if (!result.ok) {
                pushNotice(result.error, 'warning')
              }
            }}
          >
            用所选元件创建组件
          </button>
          <button
            className="btn btn-danger inspector-delete"
            type="button"
            disabled={running}
            onClick={() => removeBlocks(selectedBlockIds)}
          >
            删除所选元件
          </button>
        </div>
      </aside>
    )
  }

  if (!block) {
    return (
      <aside className="panel inspector" aria-label="属性面板">
        <InspectorHeader onCollapse={onCollapse} />
        <div className="inspector-empty">
          <div className="empty-icon" aria-hidden="true">
            ⚙
          </div>
          <p className="empty-title">未选中元件</p>
          <p className="empty-desc">单击画布中的元件，在此查看名称、参数与触发设置</p>
        </div>
        <div className="inspector-sections" aria-hidden="true">
          <div className="inspector-section">
            <span>基本</span>
            <div className="skeleton-row">
              <span className="skeleton-label" />
              <span className="skeleton-input" />
            </div>
            <div className="skeleton-row">
              <span className="skeleton-label" />
              <span className="skeleton-input" />
            </div>
          </div>
          <div className="inspector-section">
            <span>触发</span>
            <div className="skeleton-row">
              <span className="skeleton-label" />
              <span className="skeleton-input" />
            </div>
            <div className="skeleton-row">
              <span className="skeleton-label" />
              <span className="skeleton-input" />
            </div>
          </div>
        </div>
      </aside>
    )
  }

  const definition = getDefinitionForBlock(
    block,
    project.components,
    project.functionModules ?? [],
    {
      includeDone: connections.some(
        (candidate) =>
          candidate.to.blockId === block.id && candidate.to.port === COMPONENT_TRIGGER_PORT_ID,
      ),
    },
  )
  if (!definition) {
    return null
  }

  const category = getBlockCategory(definition.category)
  const accentColor = isComponentInterfaceType(definition.type)
    ? getBlockCategory('source').color
    : category.color
  const resolvedParams = resolveParams(definition, block.params)
  const mappedParamKeys = new Set(Object.values(definition.inputParamMap ?? {}))
  const boundMappedPorts = new Set(
    definition.inputs
      .filter((port) => {
        const paramKey = definition.inputParamMap?.[port.id]
        return Boolean(paramKey && isParamBinding(block.params[paramKey]))
      })
      .map((port) => port.id),
  )
  const configurableFields = definition.fields.filter(
    (field) =>
      isParamBinding(block.params[field.key]) ||
      (!mappedParamKeys.has(field.key) && !(definition.type === 'sum' && field.key === 'signs')),
  )
  const connectedInputIds = new Set(
    connections
      .filter((candidate) => candidate.to.blockId === block.id)
      .map((candidate) => candidate.to.port),
  )
  const inputValuePorts = definition.inputs.filter((port) => {
    if (port.id === COMPONENT_TRIGGER_PORT_ID || boundMappedPorts.has(port.id)) {
      return false
    }
    return !(block.type === COMPONENT_INPUT_TYPE && port.id === 'in')
  })
  const inputValueOf = (portId: string): number | undefined => {
    if (block.inputValues && Object.prototype.hasOwnProperty.call(block.inputValues, portId)) {
      const value = block.inputValues[portId]
      return typeof value === 'number' && Number.isFinite(value) ? value : undefined
    }
    return undefined
  }
  const constexprEditable =
    definition.type !== FUNCTION_CALL_BLOCK_TYPE &&
    definition.type !== PROBE_BLOCK_TYPE &&
    definition.type !== COMPONENT_INPUT_TYPE &&
    definition.type !== COMPONENT_OUTPUT_TYPE &&
    definition.type !== COMPONENT_PARAM_TYPE
  const constexprForced = isForcedConstexprType(definition.type)
  const constexprMarked = constexprForced || block.constexpr === true
  const constexprCheck = constexprEditable
    ? checkConstexprMark(block.id, blocks, connections, project.components)
    : null
  const nodeScopedId = selectedBlockId ?? block.id
  const nodeScopePrefix = parseScopedId(nodeScopedId).scope.join('::')
  const nodeOrderable = isOrderableBlockType(block.type)
  const nodeOrderEdges = selectionGraph.orderEdges.filter(
    (edge) => edge.from === block.id || edge.to === block.id,
  )
  const orderPredecessors = nodeOrderEdges.filter((edge) => edge.to === block.id)
  const orderSuccessors = nodeOrderEdges.filter((edge) => edge.from === block.id)
  const orderCandidates = nodeOrderable
    ? selectionGraph.blocks.filter(
        (candidate) =>
          candidate.id !== block.id &&
          isOrderableBlockType(candidate.type) &&
          checkOrderEdgeCandidate(
            selectionGraph.blocks,
            selectionGraph.connections,
            selectionGraph.orderEdges,
            project.components,
            block.id,
            candidate.id,
          ) === null,
      )
    : []
  const orderTargetValue = orderCandidates.some((candidate) => candidate.id === orderTargetId)
    ? orderTargetId
    : ''
  const orderBlockName = (id: string): string =>
    selectionGraph.blocks.find((candidate) => candidate.id === id)?.name ?? id
  const scopedOrderEdgeId = (localId: string): string =>
    makeScopedId(nodeScopePrefix, localId)

  const functionCallInfo =
    block.type === FUNCTION_CALL_BLOCK_TYPE
      ? resolveFunctionCall(block, project.functionModules ?? [])
      : undefined
  const functionInstanceId =
    typeof block.params.instanceId === 'string' && block.params.instanceId.trim() !== ''
      ? block.params.instanceId
      : 'default'
  const functionInstanceConfig = functionCallInfo
    ? project.functionInstances?.find(
        (entry) => entry.moduleId === functionCallInfo.module.id && entry.id === functionInstanceId,
      )
    : undefined
  const sameInstanceBlocks =
    block.type === FUNCTION_CALL_BLOCK_TYPE && functionCallInfo
      ? blocks.filter(
          (candidate) =>
            candidate.type === FUNCTION_CALL_BLOCK_TYPE &&
            candidate.params.moduleId === functionCallInfo.module.id &&
            (typeof candidate.params.instanceId === 'string' &&
            candidate.params.instanceId.trim() !== ''
              ? candidate.params.instanceId
              : 'default') === functionInstanceId,
        )
      : []

  const initArgValue = (param: ComponentParam): unknown => {
    if (
      functionInstanceConfig &&
      Object.prototype.hasOwnProperty.call(functionInstanceConfig.initArgs, param.id)
    ) {
      return functionInstanceConfig.initArgs[param.id]
    }
    return param.defaultValue
  }

  const commitParam = (key: string, value: unknown) => {
    updateBlockParams(ownerBlockId, { [key]: value })
    if (running) {
      void updateEngineParams(ownerBlockId, { [key]: value })
    }
  }

  const commitInputValue = (portId: string, value: number | null) => {
    const next = { ...(block.inputValues ?? {}) }
    if (value === null || !Number.isFinite(value)) {
      delete next[portId]
    } else {
      next[portId] = value
    }
    updateBlockInputValue(ownerBlockId, portId, value)
    if (running) {
      void updateEngineInputValues(ownerBlockId, next)
    }
  }

  const commitSumCoefficient = (inputIndex: number, coefficient: number) => {
    const raw = Array.isArray(resolvedParams.signs) ? resolvedParams.signs : [1, 1, 1, 1]
    const next = raw.map((value) =>
      typeof value === 'number' && Number.isFinite(value) ? value : 1,
    )
    const signalPorts = definition.inputs.filter((port) => port.id !== COMPONENT_TRIGGER_PORT_ID)
    while (next.length < signalPorts.length) {
      next.push(1)
    }
    next[inputIndex] = coefficient
    commitParam('signs', next)
  }

  return (
    <aside className="panel inspector" aria-label="属性面板">
      <InspectorHeader count={definition.label} onCollapse={onCollapse} />

      <div className="inspector-content">
        <div className="inspector-meta">
          <span className="cat-dot" style={{ background: accentColor }} aria-hidden="true" />
          <span className="inspector-type">{definition.label}</span>
          <span className="inspector-id" title={block.id}>
            {block.id}
          </span>
        </div>

        <label className="field-row">
          <span className="field-label">名称</span>
          <span className="field-control">
            <input
              className="field-input"
              type="text"
              value={block.name}
              onFocus={beginEdit}
              onBlur={endEdit}
              onChange={(event) => updateBlockName(ownerBlockId, event.target.value)}
            />
          </span>
        </label>

        {block.type === FUNCTION_CALL_BLOCK_TYPE && functionCallInfo && (
          <section
            className={`inspector-section-block${
              functionCallInfo.isGetter ? ' inspector-getter-section' : ''
            }`}
          >
            <h3>
              函数对象
              {functionCallInfo.isGetter && (
                <span className="badge getter-badge" title="特殊固定钩子 getter：只读快照">
                  getter
                </span>
              )}
            </h3>
            <p className="field-help">
              {functionCallInfo.module.name} ·{' '}
              {functionCallInfo.isGetter
                ? (functionCallInfo.getter?.label ?? functionCallInfo.getter?.name ?? 'getter')
                : (functionCallInfo.method?.label ?? functionCallInfo.method?.name ?? '')}
            </p>
            <label className="field-row">
              <span className="field-label">实例 id</span>
              <span className="field-control">
                <input
                  className="field-input"
                  value={functionInstanceId}
                  disabled={running}
                  onChange={(event) =>
                    commitParam('instanceId', event.target.value.trim() || 'default')
                  }
                />
              </span>
            </label>
            {functionCallInfo.isGetter && functionCallInfo.getter && (
              <>
                <h4 className="inspector-subtitle">
                  输出字段（{functionCallInfo.selectedGetterFields.length}）
                </h4>
                <div className="getter-field-list" role="group" aria-label="getter 输出字段">
                  {getterReadableFields(functionCallInfo.getter).map((field) => {
                    const checked = functionCallInfo.selectedGetterFields.some(
                      (entry) => entry.id === field.id,
                    )
                    return (
                      <label
                        className="field-checkbox getter-field-option"
                        key={field.id}
                        title={`字段 ${field.id}（${field.kind ?? 'number'}）`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={running}
                          onChange={(event) => {
                            const current = functionCallInfo.selectedGetterFields.map(
                              (entry) => entry.id,
                            )
                            const next = event.target.checked
                              ? [...current, field.id]
                              : current.filter((id) => id !== field.id)
                            updateGetterOutputs(ownerBlockId, next)
                          }}
                        />
                        <span>{field.label ?? field.id}</span>
                        <span className="getter-field-id">{field.id}</span>
                        {(field.kind ?? 'number') !== 'number' && (
                          <span
                            className={`field-kind-tag is-${
                              field.kind === 'trigger' ? 'trigger' : 'bool'
                            }`}
                          >
                            {field.kind}
                          </span>
                        )}
                      </label>
                    )
                  })}
                </div>
                <p className="field-help">
                  getter
                  为特殊固定钩子：只读返回内部状态快照，不改变实例状态。仅勾选字段生成输出端口；
                  取消已连接字段会自动断开其连线。
                </p>
              </>
            )}
            {sameInstanceBlocks.length > 0 && (
              <>
                <h4 className="inspector-subtitle">同实例函数（{sameInstanceBlocks.length}）</h4>
                <div className="function-instance-members">
                  {sameInstanceBlocks.map((candidate) => {
                    const resolved = resolveFunctionCall(candidate, project.functionModules ?? [])
                    const memberLabel = resolved
                      ? resolved.isGetter
                        ? (resolved.getter?.label ?? resolved.getter?.name ?? 'getter')
                        : (resolved.method?.label ?? resolved.method?.name ?? '')
                      : String(candidate.params.method ?? candidate.name)
                    return (
                      <button
                        key={candidate.id}
                        type="button"
                        className={`function-instance-member${
                          candidate.id === block.id ? ' is-current' : ''
                        }`}
                        title={`选择节点 ${candidate.name}`}
                        onClick={() =>
                          selectBlock(
                            scopedBlock && scopedBlock.internal
                              ? makeScopedId(scopedBlock.scopePrefix, candidate.id)
                              : (selectedBlockId ?? candidate.id),
                          )
                        }
                      >
                        {memberLabel}
                        <span>{candidate.name}</span>
                      </button>
                    )
                  })}
                </div>
              </>
            )}
            {functionCallInfo.module.params.length > 0 && (
              <>
                <h4 className="inspector-subtitle">初始化参数</h4>
                {functionCallInfo.module.params.map((param) => {
                  const value = initArgValue(param)
                  if (param.kind === 'boolean') {
                    return (
                      <label className="field-checkbox" key={param.id}>
                        <input
                          type="checkbox"
                          checked={value === true}
                          disabled={running}
                          onChange={(event) =>
                            updateFunctionInstanceInitArg(
                              functionCallInfo.module.id,
                              functionInstanceId,
                              param.id,
                              event.target.checked,
                            )
                          }
                        />
                        <span>{param.label}</span>
                      </label>
                    )
                  }
                  return (
                    <label className="field-row" key={param.id}>
                      <span className="field-label">{param.label}</span>
                      <span className="field-control">
                        <input
                          className="field-input"
                          type={param.kind === 'number' ? 'number' : 'text'}
                          value={
                            param.kind === 'number'
                              ? typeof value === 'number'
                                ? value
                                : 0
                              : typeof value === 'string'
                                ? value
                                : JSON.stringify(value ?? '')
                          }
                          disabled={running}
                          onChange={(event) =>
                            updateFunctionInstanceInitArg(
                              functionCallInfo.module.id,
                              functionInstanceId,
                              param.id,
                              param.kind === 'number'
                                ? Number(event.target.value)
                                : event.target.value,
                            )
                          }
                        />
                      </span>
                    </label>
                  )
                })}
              </>
            )}
            <p className="field-help">
              init 在对象实例创建 /
              仿真复位时自动调用；暂停时修改初始化参数会在该实例下次调用时按新参数重新初始化，不重置仿真
              tick。
            </p>
          </section>
        )}

        {constexprEditable && constexprCheck && (
          <section className="inspector-section-block">
            <h3>
              常量表达式
              {constexprMarked && <span className="badge">constexpr</span>}
            </h3>
            <label className="field-checkbox">
              <input
                type="checkbox"
                checked={constexprMarked}
                disabled={constexprForced || running || (!constexprMarked && !constexprCheck.ok)}
                onChange={(event) => updateBlockConstexpr(ownerBlockId, event.target.checked)}
              />
              <span>只在启动时求值一次</span>
            </label>
            {constexprForced ? (
              <p className="field-help">
                常量源天然是常量表达式，固定启用 constexpr，不能关闭；参数变化后自动重新求值。
              </p>
            ) : (
              <p className="field-help">
                输入均为常数时，标记后按拓扑序在启动阶段求值一次，输出保持为常数，不再参与后续 tick
                调度。上游常数或参数变化后会自动重新折叠。
              </p>
            )}
            {definition.type === COMPONENT_BLOCK_TYPE && (
              <p className="field-help">
                组件要求所有输入为常数，且内部元件、组件、函数全部标记 constexpr。
              </p>
            )}
            {definition.isFunction && (
              <p className="field-help">
                constexpr 函数应为纯函数：输入或参数变化时会重新求值一次，不应依赖内部状态。
              </p>
            )}
            {!constexprMarked && !constexprCheck.ok && (
              <p className="field-help">当前不可标记：{constexprCheck.reason}。</p>
            )}
            {constexprMarked && !constexprCheck.ok && (
              <p className="inspector-running">
                当前已不满足折叠条件（{constexprCheck.reason}），仿真时会按普通元件运行。
              </p>
            )}
            {running && <p className="inspector-running">运行中不可修改常量表达式标记。</p>}
          </section>
        )}

        <section className="inspector-section-block">
          <h3>参数</h3>
          {definition.type === 'variable' && (
            <p className="field-help">set 端口连接后：首次触发使用初始值，随后跟随写入值更新。</p>
          )}
          {configurableFields.length === 0 ? (
            <p className="field-help">该元件没有可编辑参数。</p>
          ) : (
            configurableFields.map((field) => {
              const rawValue = Object.prototype.hasOwnProperty.call(block.params, field.key)
                ? block.params[field.key]
                : resolvedParams[field.key]
              const binding = isParamBinding(rawValue) ? rawValue : null
              const componentParams =
                selectionGraph.component && !definition.isComponent
                  ? selectionGraph.component.params
                  : undefined
              return (
                <ParamFieldEditor
                  key={field.key}
                  field={field}
                  value={binding ? null : rawValue}
                  disabled={false}
                  componentParams={componentParams}
                  boundParamId={binding?.$param ?? null}
                  onBind={(key, paramId) => {
                    if (paramId) {
                      commitParam(key, { $param: paramId })
                    } else {
                      const fallback = definition.defaultParams[key]
                      commitParam(
                        key,
                        fallback === undefined
                          ? field.kind === 'number'
                            ? 0
                            : null
                          : structuredClone(fallback),
                      )
                    }
                  }}
                  onCommit={commitParam}
                  onFocus={beginEdit}
                  onBlur={endEdit}
                />
              )
            })
          )}
        </section>

        {inputValuePorts.length > 0 && (
          <section className="inspector-section-block">
            <h3>输入设定值</h3>
            <p className="field-help">
              端口未连接时使用这里的常数；连接导线后设定值自动停用，改用输入信号。
            </p>
            <div className={`input-value-grid${definition.type === 'sum' ? ' is-sum-inputs' : ''}`}>
              {inputValuePorts.map((port) => {
                const connected = connectedInputIds.has(port.id)
                const value = inputValueOf(port.id)
                const portKind = port.kind ?? 'number'
                const inputIndex =
                  definition.type === 'sum'
                    ? definition.inputs.findIndex((candidate) => candidate.id === port.id)
                    : -1
                const sumSigns =
                  inputIndex >= 0 && Array.isArray(resolvedParams.signs)
                    ? resolvedParams.signs
                    : null
                const coefficient =
                  sumSigns !== null
                    ? typeof sumSigns[inputIndex] === 'number' &&
                      Number.isFinite(sumSigns[inputIndex])
                      ? sumSigns[inputIndex]
                      : 1
                    : undefined
                return (
                  <label
                    className={`field-row${definition.type === 'sum' ? ' sum-input-row' : ''}`}
                    key={port.id}
                  >
                    <span className="field-label">
                      {port.label || port.id}
                      {port.label !== port.id && <span className="field-unit">{port.id}</span>}
                      {port.unit && <em className="field-unit">{port.unit}</em>}
                      {portKind === 'bool' && <span className="field-kind-tag is-bool">bool</span>}
                      {portKind === 'trigger' && (
                        <span className="field-kind-tag is-trigger">trigger</span>
                      )}
                    </span>
                    <span
                      className={`field-control${
                        definition.type === 'sum' ? ' sum-input-controls' : ''
                      }`}
                    >
                      {definition.type === 'sum' && inputIndex >= 0 && (
                        <NumberInput
                          value={coefficient ?? 1}
                          step={0.1}
                          ariaLabel={`${port.label || port.id} 比例系数`}
                          onCommit={(next) => commitSumCoefficient(inputIndex, next)}
                          onFocus={beginEdit}
                          onBlur={endEdit}
                        />
                      )}
                      <InputConstantInput
                        value={value}
                        disabled={connected}
                        kind={portKind}
                        ariaLabel={`${port.label || port.id} 输入设定值`}
                        onCommit={(next) => commitInputValue(port.id, next)}
                        onFocus={beginEdit}
                        onBlur={endEdit}
                      />
                    </span>
                  </label>
                )
              })}
            </div>
          </section>
        )}

        {definition.isComponent && typeof block.params.componentId === 'string' && (
          <section className="inspector-section-block">
            <h3>组件</h3>
            <p className="field-help">点击组件标题或下方按钮可进入内部编辑；组件可继续嵌套。</p>
            <p className="field-help">
              触发输入（__trigger）可选：未连接时组件位于根作用域、每 tick 执行；接入触发源或上游
              触发完成（__done）后成为触发作用域节点。触发输入为低时整个组件冻结、不读取输入，
              触发完成无效；可用本组件的触发完成输出（__done）连接下游触发输入（__trigger）延续作用域。
            </p>
            <button
              className="btn"
              type="button"
              disabled={running}
              onClick={() => enterComponent(block.params.componentId as string)}
            >
              进入组件编辑
            </button>
          </section>
        )}

        <section className="inspector-section-block inspector-order-section">
          <h3>执行顺序</h3>
          <p className="field-help">
            顺序约束只影响同一 tick 内的调度先后，不传递数据、不占用触发端口、不传播冻结；已有数据 /
            触发依赖能确定先后时无需添加，只对语义上必须先后但无因果关系的节点补最少量约束。
          </p>
          {!nodeOrderable && (
            <p className="field-help">当前节点类型不支持作为顺序约束端点。</p>
          )}
          {nodeOrderable && (
            <>
              {nodeOrderEdges.length === 0 && (
                <p className="field-help">当前节点没有顺序约束。</p>
              )}
              {orderPredecessors.length > 0 && (
                <div className="inspector-order-list">
                  {orderPredecessors.map((edge) => (
                    <div className="inspector-order-item" key={edge.id}>
                      <span>前驱：{orderBlockName(edge.from)}</span>
                      <button
                        className="btn btn-small"
                        type="button"
                        disabled={running}
                        aria-label={`删除顺序约束 ${edge.from} → ${edge.to}`}
                        onClick={() => removeOrderEdges([scopedOrderEdgeId(edge.id)])}
                      >
                        删除
                      </button>
                    </div>
                  ))}
                </div>
              )}
              {orderSuccessors.length > 0 && (
                <div className="inspector-order-list">
                  {orderSuccessors.map((edge) => (
                    <div className="inspector-order-item" key={edge.id}>
                      <span>后继：{orderBlockName(edge.to)}</span>
                      <button
                        className="btn btn-small"
                        type="button"
                        disabled={running}
                        aria-label={`删除顺序约束 ${edge.from} → ${edge.to}`}
                        onClick={() => removeOrderEdges([scopedOrderEdgeId(edge.id)])}
                      >
                        删除
                      </button>
                    </div>
                  ))}
                </div>
              )}
              <label className="field-row">
                <span className="field-label">添加顺序约束</span>
                <span className="field-control">
                  <select
                    aria-label="顺序约束目标"
                    value={orderTargetValue}
                    disabled={running || orderCandidates.length === 0}
                    onChange={(event) => setOrderTargetId(event.target.value)}
                  >
                    <option value="">
                      {orderCandidates.length === 0 ? '没有合法目标节点' : '选择目标节点…'}
                    </option>
                    {orderCandidates.map((candidate) => (
                      <option key={candidate.id} value={candidate.id}>
                        {candidate.name}（{candidate.id}）
                      </option>
                    ))}
                  </select>
                </span>
              </label>
              <button
                className="btn btn-small"
                type="button"
                disabled={running || !orderTargetValue}
                onClick={() => {
                  if (!orderTargetValue) {
                    return
                  }
                  const targetScopedId = makeScopedId(nodeScopePrefix, orderTargetValue)
                  const error = checkOrderEdgeCandidate(
                    selectionGraph.blocks,
                    selectionGraph.connections,
                    selectionGraph.orderEdges,
                    project.components,
                    block.id,
                    orderTargetValue,
                  )
                  if (error) {
                    pushNotice(error, 'warning')
                    return
                  }
                  addOrderEdge(nodeScopedId, targetScopedId)
                  setOrderTargetId('')
                }}
              >
                添加顺序约束
              </button>
            </>
          )}
        </section>

        <section className="inspector-section-block">
          <h3>说明</h3>
          <p className="inspector-description">{definition.description}</p>
          <p className="field-help">
            端口：{definition.inputs.map((port) => port.id).join(' / ') || '无'} →{' '}
            {definition.outputs.map((port) => port.id).join(' / ') || '无'}
          </p>
        </section>

        <button
          className="btn btn-danger inspector-delete"
          type="button"
          disabled={running}
          onClick={() => removeBlocks([ownerBlockId])}
        >
          删除元件
        </button>

        {running && (
          <p className="inspector-running">运行中：参数修改从下一 tick 生效；拓扑与触发已锁定。</p>
        )}
      </div>
    </aside>
  )
}
