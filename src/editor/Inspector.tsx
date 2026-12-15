import { useMemo, useState, type ReactNode } from 'react'
import {
  getBlockCategory,
  isForcedConstexprType,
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
import type { ComponentParam } from '../schema/project'
import { updateEngineInputValues, updateEngineParams } from '../engine/client'
import { useEngineStore } from '../store/engineStore'
import { currentGraphOf, useProjectStore } from '../store/projectStore'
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
  const project = useProjectStore((state) => state.project)
  const editStack = useProjectStore((state) => state.editStack)
  const graph = useMemo(() => currentGraphOf(project, editStack), [editStack, project])
  const blocks = graph.blocks
  const connections = graph.connections
  const tickRate = project.global.tickRate
  const block =
    selectedBlockIds.length === 1
      ? blocks.find((candidate) => candidate.id === selectedBlockIds[0])
      : undefined
  const updateBlockName = useProjectStore((state) => state.updateBlockName)
  const updateBlockParams = useProjectStore((state) => state.updateBlockParams)
  const updateBlockInputValue = useProjectStore((state) => state.updateBlockInputValue)
  const updateBlockTrigger = useProjectStore((state) => state.updateBlockTrigger)
  const updateBlockConstexpr = useProjectStore((state) => state.updateBlockConstexpr)
  const removeBlocks = useProjectStore((state) => state.removeBlocks)
  const removeConnections = useProjectStore((state) => state.removeConnections)
  const beginEdit = useProjectStore((state) => state.beginEdit)
  const endEdit = useProjectStore((state) => state.endEdit)
  const createComponentFromSelection = useProjectStore(
    (state) => state.createComponentFromSelection,
  )
  const enterComponent = useProjectStore((state) => state.enterComponent)
  const pushNotice = useUiStore((state) => state.pushNotice)
  const running = useEngineStore((state) => state.status.running)

  const connection = selectedConnectionId
    ? connections.find((candidate) => candidate.id === selectedConnectionId)
    : undefined
  const edgeSource = connection
    ? blocks.find((candidate) => candidate.id === connection.from.blockId)
    : undefined
  const edgeTarget = connection
    ? blocks.find((candidate) => candidate.id === connection.to.blockId)
    : undefined

  if (selectedBlockIds.length === 0 && connection) {
    return (
      <aside className="panel inspector" aria-label="属性面板">
        <InspectorHeader count="连线" onCollapse={onCollapse} />
        <div className="inspector-content">
          <div className="inspector-meta">
            <span className="cat-dot" style={{ background: 'var(--accent)' }} aria-hidden="true" />
            <span className="inspector-type">已选中连线</span>
            <span className="inspector-id" title={connection.id}>
              {connection.id}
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
            onClick={() => removeConnections([connection.id])}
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

  const definition = getDefinitionForBlock(block, project.components)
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
  const triggerLocked = running || definition.continuous === true
  const triggerHidden = definition.hideTrigger === true
  const constexprEditable =
    definition.type !== COMPONENT_INPUT_TYPE &&
    definition.type !== COMPONENT_OUTPUT_TYPE &&
    definition.type !== COMPONENT_PARAM_TYPE
  const constexprForced = isForcedConstexprType(definition.type)
  const constexprMarked = constexprForced || block.constexpr === true
  const constexprCheck = constexprEditable
    ? checkConstexprMark(block.id, blocks, connections, project.components)
    : null

  const commitParam = (key: string, value: unknown) => {
    updateBlockParams(block.id, { [key]: value })
    if (running) {
      void updateEngineParams(block.id, { [key]: value })
    }
  }

  const commitInputValue = (portId: string, value: number | null) => {
    const next = { ...(block.inputValues ?? {}) }
    if (value === null || !Number.isFinite(value)) {
      delete next[portId]
    } else {
      next[portId] = value
    }
    updateBlockInputValue(block.id, portId, value)
    if (running) {
      void updateEngineInputValues(block.id, next)
    }
  }

  const commitSumCoefficient = (inputIndex: number, coefficient: number) => {
    const raw = Array.isArray(resolvedParams.signs) ? resolvedParams.signs : [1, 1, 1, 1]
    const next = raw.map((value) =>
      typeof value === 'number' && Number.isFinite(value) ? value : 1,
    )
    while (next.length < definition.inputs.length) {
      next.push(1)
    }
    next[inputIndex] = coefficient
    commitParam('signs', next)
  }

  const commitTrigger = (patch: { period?: number; offset?: number; priority?: number }) => {
    updateBlockTrigger(block.id, patch)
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
              onChange={(event) => updateBlockName(block.id, event.target.value)}
            />
          </span>
        </label>

        <section className="inspector-section-block">
          <h3>
            触发
            {definition.continuous && <span className="badge">连续</span>}
          </h3>
          {triggerHidden && (
            <p className="field-help">组件实例的触发由内部块决定，拓扑在组件编辑器中配置。</p>
          )}
          <div className="field-grid" hidden={triggerHidden}>
            <label className="field-row">
              <span className="field-label">
                周期 period <em className="field-unit">tick</em>
              </span>
              <span className="field-control">
                <NumberInput
                  value={block.trigger.period}
                  min={1}
                  step={1}
                  disabled={triggerLocked}
                  onCommit={(value) => {
                    const period = Math.max(1, Math.round(value))
                    commitTrigger({
                      period,
                      offset: block.trigger.offset >= period ? 0 : block.trigger.offset,
                    })
                  }}
                  onFocus={beginEdit}
                  onBlur={endEdit}
                />
              </span>
            </label>
            <label className="field-row">
              <span className="field-label">
                偏移 offset <em className="field-unit">tick</em>
              </span>
              <span className="field-control">
                <NumberInput
                  value={block.trigger.offset}
                  min={0}
                  max={block.trigger.period - 1}
                  step={1}
                  disabled={triggerLocked}
                  onCommit={(value) =>
                    commitTrigger({
                      offset: Math.min(Math.max(0, Math.round(value)), block.trigger.period - 1),
                    })
                  }
                  onFocus={beginEdit}
                  onBlur={endEdit}
                />
              </span>
            </label>
            <label className="field-row">
              <span className="field-label">
                优先级 <em className="field-unit">整数</em>
              </span>
              <span className="field-control">
                <NumberInput
                  value={block.trigger.priority}
                  step={1}
                  disabled={triggerLocked}
                  onCommit={(value) => commitTrigger({ priority: Math.round(value) })}
                  onFocus={beginEdit}
                  onBlur={endEdit}
                />
              </span>
            </label>
          </div>
          <p className="field-help" hidden={triggerHidden}>
            period / offset 单位为 tick（当前 tickRate = {tickRate.toLocaleString('zh-CN')}）：
            period ≈ {((block.trigger.period / tickRate) * 1000).toFixed(4)} ms，offset ≈{' '}
            {((block.trigger.offset / tickRate) * 1000).toFixed(4)} ms。
            {definition.continuous
              ? ' 连续块 period 固定为 1、offset 固定为 0，dt = 1 / tickRate。'
              : ' 触发时更新输出，其余 tick 保持；运行中修改触发需暂停。'}
          </p>
        </section>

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
                onChange={(event) => updateBlockConstexpr(block.id, event.target.checked)}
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
                graph.component && !definition.isComponent ? graph.component.params : undefined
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
              触发输入「触发」可选：连接 data_ready、逻辑 bool 或触发输出后，组件只在触发时执行，
              其余 tick 保持内部状态和输出。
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
          onClick={() => removeBlocks([block.id])}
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
