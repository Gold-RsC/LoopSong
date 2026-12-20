import { useEffect, useMemo, useRef, useState } from 'react'
import { getBlockDefinition } from '../blocks/catalog'
import { getEngineScopeCsv, updateEngineParams } from '../engine/client'
import { signalAliasByTarget } from '../engine/signalAliases'
import { useEngineStore } from '../store/engineStore'
import { downloadText } from '../store/persistence'
import { useProjectStore } from '../store/projectStore'
import { useThemeStore } from '../store/themeStore'
import { useUiStore } from '../store/uiStore'
import {
  LAYOUT_DRAG_OVERSCROLL,
  SCOPE_MAX_HEIGHT,
  SCOPE_MIN_HEIGHT,
  useLayoutStore,
} from '../store/layoutStore'
import LayoutResizer from '../editor/LayoutResizer'
import MeasureDialog, { type ScopeMeasureSnapshot } from './MeasureDialog'
import type { SnapMode } from './scopeAnalysis'
import { buildScopeCsv } from './scopeExport'
import UPlotChart, {
  type ScopeSelectionRange,
  type ScopeSeries,
  type UPlotChartHandle,
} from './UPlotChart'

const DARK_CHANNEL_COLORS = [
  '#f2b94b',
  '#4ea8ff',
  '#d977f0',
  '#3ecf8e',
  '#ff7a7a',
  '#7ee2b8',
  '#c0a2ff',
  '#ffa94d',
]

const LIGHT_CHANNEL_COLORS = [
  '#b77900',
  '#1669c9',
  '#9c27b0',
  '#0f8a5f',
  '#d33f3f',
  '#0f766e',
  '#6d4aff',
  '#c2410c',
]

type TriggerMode = 'auto' | 'normal' | 'free'
type TriggerEdge = 'rising' | 'falling'

interface ScopeNumberInputProps {
  value: number
  ariaLabel: string
  min?: number
  max?: number
  step?: number
  suffix?: string
  disabled?: boolean
  onCommit: (value: number) => void
}

function ScopeNumberInput({
  value,
  ariaLabel,
  min,
  max,
  step,
  suffix,
  disabled,
  onCommit,
}: ScopeNumberInputProps) {
  const [focused, setFocused] = useState(false)
  const [draft, setDraft] = useState('')

  return (
    <span className="scope-number-wrap">
      <input
        className="scope-select scope-number"
        type="number"
        aria-label={ariaLabel}
        min={min}
        max={max}
        step={step}
        disabled={disabled}
        value={focused ? draft : String(value)}
        onFocus={() => {
          setFocused(true)
          setDraft(String(value))
        }}
        onChange={(event) => {
          const raw = event.target.value
          setDraft(raw)
          const parsed = Number(raw)
          if (raw.trim() !== '' && Number.isFinite(parsed)) {
            onCommit(parsed)
          }
        }}
        onBlur={() => setFocused(false)}
      />
      {suffix && <span className="scope-number-suffix">{suffix}</span>}
    </span>
  )
}

function isTriggerMode(value: unknown): value is TriggerMode {
  return value === 'auto' || value === 'normal' || value === 'free'
}

function isTriggerEdge(value: unknown): value is TriggerEdge {
  return value === 'rising' || value === 'falling'
}

function isSnapMode(value: unknown): value is SnapMode {
  return value === 'off' || value === 'sample' || value === 'zero' || value === 'extrema'
}

type ScopeToolGroupId = 'display' | 'trigger' | 'cursor' | 'measure' | 'export'

interface ScopeToolGroupProps {
  id: ScopeToolGroupId
  label: string
  expanded: boolean
  onToggle: (id: ScopeToolGroupId) => void
  onCollapse: (id: ScopeToolGroupId) => void
  children: React.ReactNode
}

function ScopeToolGroup({
  id,
  label,
  expanded,
  onToggle,
  onCollapse,
  children,
}: ScopeToolGroupProps) {
  const bodyRef = useRef<HTMLDivElement>(null)
  const innerRef = useRef<HTMLDivElement>(null)
  const collapseTimerRef = useRef<number | null>(null)
  const [contentWidth, setContentWidth] = useState(0)

  const clearCollapseTimer = () => {
    if (collapseTimerRef.current != null) {
      window.clearTimeout(collapseTimerRef.current)
      collapseTimerRef.current = null
    }
  }

  const hasFocusInside = () => {
    const active = document.activeElement
    return active instanceof HTMLElement && Boolean(bodyRef.current?.contains(active))
  }

  const scheduleCollapse = (delay: number) => {
    clearCollapseTimer()
    if (!expanded || hasFocusInside()) {
      return
    }
    collapseTimerRef.current = window.setTimeout(() => {
      collapseTimerRef.current = null
      if (!hasFocusInside()) {
        onCollapse(id)
      }
    }, delay)
  }

  useEffect(() => {
    const body = bodyRef.current
    if (!body) {
      return
    }
    body.toggleAttribute('inert', !expanded)
    if (!expanded) {
      const active = document.activeElement
      if (active instanceof HTMLElement && body.contains(active)) {
        active.blur()
      }
    }
  }, [expanded])

  useEffect(() => () => clearCollapseTimer(), [])

  useEffect(() => {
    const inner = innerRef.current
    if (!inner) {
      return
    }
    const update = () => {
      setContentWidth(Math.ceil(Math.max(inner.scrollWidth, inner.getBoundingClientRect().width)))
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(inner)
    return () => observer.disconnect()
  }, [])

  return (
    <section
      className={`scope-tool-group${expanded ? ' is-open' : ''}`}
      aria-label={label}
      onMouseEnter={clearCollapseTimer}
      onMouseLeave={() => scheduleCollapse(200)}
      onFocusCapture={clearCollapseTimer}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          scheduleCollapse(0)
        }
      }}
    >
      <button
        type="button"
        className="scope-tool-group-toggle"
        aria-expanded={expanded}
        onClick={() => onToggle(id)}
      >
        <span>{label}</span>
        <span className="scope-tool-group-caret" aria-hidden="true">
          »
        </span>
      </button>
      <div
        ref={bodyRef}
        className="scope-tool-group-collapse"
        style={{ width: expanded ? `${contentWidth}px` : '0px' }}
        aria-hidden={!expanded}
      >
        <div ref={innerRef} className="scope-tool-group-collapse-inner">
          <div className="scope-tool-group-items">{children}</div>
        </div>
      </div>
    </section>
  )
}

export default function ScopePanel() {
  const project = useProjectStore((state) => state.project)
  const updateBlockParams = useProjectStore((state) => state.updateBlockParams)
  const frames = useEngineStore((state) => state.scopeFrames)
  const pushNotice = useUiStore((state) => state.pushNotice)
  const theme = useThemeStore((state) => state.theme)
  const channelColors = theme === 'light' ? LIGHT_CHANNEL_COLORS : DARK_CHANNEL_COLORS
  const scopeHeight = useLayoutStore((state) => state.scopeHeight)
  const scopeCollapsed = useLayoutStore((state) => state.scopeCollapsed)
  const setScopeHeight = useLayoutStore((state) => state.setScopeHeight)
  const setScopeCollapsed = useLayoutStore((state) => state.setScopeCollapsed)
  const resetScopeHeight = useLayoutStore((state) => state.resetScopeHeight)
  const [selectedScopeId, setSelectedScopeId] = useState<string | null>(null)
  const [hiddenChannels, setHiddenChannels] = useState<Set<string>>(new Set())
  const [yScale, setYScale] = useState(1)
  const [expandedGroup, setExpandedGroup] = useState<ScopeToolGroupId | null>(null)
  const [scopeFullscreen, setScopeFullscreen] = useState(false)
  const [snapMode, setSnapMode] = useState<SnapMode>('off')
  const [snapChannelKey, setSnapChannelKey] = useState('')
  const [selection, setSelection] = useState<ScopeSelectionRange | null>(null)
  const [measureSnapshot, setMeasureSnapshot] = useState<ScopeMeasureSnapshot | null>(null)
  const chartRef = useRef<UPlotChartHandle>(null)
  const plotRef = useRef<HTMLDivElement>(null)
  const collapsedButtonRef = useRef<HTMLButtonElement>(null)
  const collapseButtonRef = useRef<HTMLButtonElement>(null)
  const pendingScopeFocusRef = useRef<'collapsed' | 'expanded' | null>(null)
  const isScopeFullscreen = scopeFullscreen && !scopeCollapsed

  useEffect(() => {
    const pending = pendingScopeFocusRef.current
    if (!pending) return
    pendingScopeFocusRef.current = null
    if (pending === 'collapsed') {
      collapsedButtonRef.current?.focus()
    } else {
      collapseButtonRef.current?.focus()
    }
  }, [scopeCollapsed])

  useEffect(() => {
    if (!isScopeFullscreen) {
      return
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        setScopeFullscreen(false)
      }
    }
    window.addEventListener('keydown', handleKeyDown, true)
    return () => window.removeEventListener('keydown', handleKeyDown, true)
  }, [isScopeFullscreen])

  useEffect(() => {
    if (scopeCollapsed) {
      return
    }
    const plot = plotRef.current
    if (!plot) {
      return
    }
    const handleWheel = (event: WheelEvent) => {
      if (event.deltaY === 0) {
        return
      }
      event.preventDefault()
      const delta = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY
      const factor = Math.exp(Math.max(-0.35, Math.min(0.35, delta * 0.0015)))
      setYScale((previous) => {
        const next = Math.min(50, Math.max(0.05, previous * factor))
        return Number(next.toFixed(3))
      })
    }
    plot.addEventListener('wheel', handleWheel, { passive: false })
    return () => plot.removeEventListener('wheel', handleWheel)
  }, [scopeCollapsed])

  const scopes = useMemo(
    () => project.blocks.filter((block) => block.type === 'scope'),
    [project.blocks],
  )

  const activeScope = scopes.find((scope) => scope.id === selectedScopeId) ?? scopes[0]
  const scopeParams = activeScope?.params ?? {}

  const triggerMode: TriggerMode = isTriggerMode(scopeParams.triggerMode)
    ? scopeParams.triggerMode
    : 'auto'
  const triggerEdge: TriggerEdge = isTriggerEdge(scopeParams.triggerEdge)
    ? scopeParams.triggerEdge
    : 'rising'
  const triggerLevelValue = Number(scopeParams.triggerLevel ?? 0)
  const triggerLevel = Number.isFinite(triggerLevelValue) ? triggerLevelValue : 0
  const triggerHoldoffValue = Number(scopeParams.triggerHoldoff ?? 0)
  const triggerHoldoff =
    Number.isFinite(triggerHoldoffValue) && triggerHoldoffValue > 0 ? triggerHoldoffValue : 0
  const triggerPreFractionValue = Number(scopeParams.triggerPreFraction ?? 0.3)
  const triggerPreFraction = Number.isFinite(triggerPreFractionValue)
    ? Math.min(0.99, Math.max(0, triggerPreFractionValue))
    : 0.3

  const series = useMemo<ScopeSeries[]>(() => {
    if (!activeScope) {
      return []
    }
    const definition = getBlockDefinition('scope')
    const order = new Map(definition?.inputs.map((port, index) => [port.id, index]) ?? [])
    const connections = project.connections
      .filter((connection) => connection.to.blockId === activeScope.id)
      .sort((left, right) => (order.get(left.to.port) ?? 99) - (order.get(right.to.port) ?? 99))
    const aliasByTarget = signalAliasByTarget(project)

    return connections.map((connection, index) => {
      const source = project.blocks.find((block) => block.id === connection.from.blockId)
      const canonical = `${connection.from.blockId}.${connection.from.port}`
      const alias = aliasByTarget.get(canonical)
      return {
        key: connection.to.port,
        label: alias
          ? `${alias}（${source?.name ?? '?'} · ${connection.from.port}）`
          : `${source?.name ?? '?'} · ${connection.from.port}`,
        color: channelColors[index % channelColors.length],
      }
    })
  }, [activeScope, channelColors, project])

  const visibleSeries = useMemo(
    () => series.filter((entry) => !hiddenChannels.has(entry.key)),
    [hiddenChannels, series],
  )

  const snapChannelKeyResolved = visibleSeries.some((entry) => entry.key === snapChannelKey)
    ? snapChannelKey
    : (visibleSeries[0]?.key ?? '')
  const snapChannelIndex = Math.max(
    0,
    visibleSeries.findIndex((entry) => entry.key === snapChannelKeyResolved),
  )

  const storedTriggerSource =
    typeof scopeParams.triggerSource === 'string' ? scopeParams.triggerSource : ''
  const triggerSourceKey =
    storedTriggerSource && series.some((entry) => entry.key === storedTriggerSource)
      ? storedTriggerSource
      : (series[0]?.key ?? null)

  const frame = activeScope
    ? frames.find((candidate) => candidate.scopeId === activeScope.id)
    : undefined

  const chartData = useMemo(() => {
    if (!frame) {
      return {
        time: [] as number[],
        channels: visibleSeries.map(() => [] as number[]),
        waitingTrigger: false,
      }
    }
    const byPort = new Map(frame.channels.map((channel) => [channel.portId, channel.data]))
    return {
      time: Array.from(frame.time),
      channels: visibleSeries.map((entry) => {
        const data = byPort.get(entry.key)
        return data ? Array.from(data) : []
      }),
      waitingTrigger: triggerMode === 'normal' && !frame.triggered,
    }
  }, [frame, triggerMode, visibleSeries])

  const hasData = chartData.time.length > 0
  const timeWindow = Number(activeScope?.params.timeWindow ?? 0.02)
  const triggerMarkerVisible =
    Boolean(activeScope) &&
    triggerMode !== 'free' &&
    Boolean(frame?.triggered) &&
    visibleSeries.length > 0

  const updateScopeParam = (patch: Record<string, unknown>) => {
    if (!activeScope) {
      return
    }
    if ('timeWindow' in patch) {
      setSelection(null)
    }
    updateBlockParams(activeScope.id, patch)
    void updateEngineParams(activeScope.id, patch)
  }

  const toggleChannel = (key: string) => {
    setHiddenChannels((previous) => {
      const next = new Set(previous)
      if (next.has(key)) {
        next.delete(key)
      } else {
        next.add(key)
      }
      return next
    })
  }

  const handleExport = async () => {
    if (!activeScope) {
      return
    }
    const csv = await getEngineScopeCsv(activeScope.id)
    if (!csv) {
      pushNotice('暂无示波器数据可导出', 'warning')
      return
    }
    downloadText(`${activeScope.name}.csv`, csv, 'text/csv')
    pushNotice('示波器数据已导出为 CSV', 'info')
  }

  const handleExportPng = () => {
    if (!activeScope) {
      return
    }
    const dataUrl = chartRef.current?.exportPng() ?? null
    if (!dataUrl) {
      pushNotice('当前没有可导出的波形画面', 'warning')
      return
    }
    const anchor = document.createElement('a')
    anchor.href = dataUrl
    anchor.download = `${activeScope.name}-波形.png`
    anchor.click()
    pushNotice('已导出波形截图 PNG', 'info')
  }

  const handleExportSelection = () => {
    if (!activeScope || !selection) {
      pushNotice('请先拖动框选一个区间', 'warning')
      return
    }
    const csv = buildScopeCsv(
      chartData.time,
      chartData.channels,
      visibleSeries.map((entry) => entry.key),
      selection.startTime,
      selection.endTime,
    )
    downloadText(`${activeScope.name}-区间.csv`, csv, 'text/csv')
    pushNotice('已导出区间 CSV', 'info')
  }

  const openMeasureDialog = () => {
    if (!activeScope) {
      return
    }
    setMeasureSnapshot({
      time: chartData.time,
      channels: chartData.channels.map((channel) => channel.slice()),
      series: visibleSeries.map((entry) => ({ ...entry })),
      timeWindow: Number.isFinite(timeWindow) ? timeWindow : 0.02,
    })
  }

  const toggleGroup = (id: ScopeToolGroupId) => {
    setExpandedGroup((previous) => (previous === id ? null : id))
  }

  const collapseGroup = (id: ScopeToolGroupId) => {
    setExpandedGroup((previous) => (previous === id ? null : previous))
  }

  const triggerStatus =
    triggerMode === 'free'
      ? '自由运行'
      : triggerMode === 'normal'
        ? frame?.triggered
          ? '已触发'
          : '等待触发'
        : frame?.triggered
          ? '已触发'
          : hasData
            ? 'Auto（未触发）'
            : '待采集'
  const triggerStatusTone =
    triggerStatus === '已触发'
      ? 'ok'
      : triggerStatus === '等待触发' || triggerStatus.startsWith('Auto')
        ? 'warn'
        : 'dim'

  if (scopeCollapsed) {
    return (
      <section className="scope-panel scope-panel-collapsed" aria-label="示波器">
        <button
          ref={collapsedButtonRef}
          type="button"
          className="scope-collapsed-button"
          aria-label="展开示波器面板"
          title="展开示波器面板"
          onClick={() => {
            pendingScopeFocusRef.current = 'expanded'
            setScopeFullscreen(false)
            setScopeCollapsed(false)
          }}
        >
          <span className="scope-collapsed-arrow" aria-hidden="true">
            »
          </span>
          <span className="scope-collapsed-title">示波器</span>
          {activeScope && (
            <span className="scope-collapsed-meta">
              {visibleSeries.length} 通道 · 时基{' '}
              {Number.isFinite(timeWindow) ? `${Number((timeWindow * 1000).toFixed(3))} ms` : '—'}
            </span>
          )}
        </button>
      </section>
    )
  }

  return (
    <section
      className={`scope-panel${isScopeFullscreen ? ' scope-panel-fullscreen' : ''}`}
      style={isScopeFullscreen ? undefined : { height: `${scopeHeight}px` }}
      aria-label="示波器"
    >
      {!isScopeFullscreen && (
        <LayoutResizer
          orientation="horizontal"
          ariaLabel="调整示波器面板高度"
          value={scopeHeight}
          min={SCOPE_MIN_HEIGHT}
          max={SCOPE_MAX_HEIGHT}
          deltaSign={-1}
          increaseKey="ArrowUp"
          decreaseKey="ArrowDown"
          onResize={setScopeHeight}
          onReset={resetScopeHeight}
          collapseThreshold={SCOPE_MIN_HEIGHT - LAYOUT_DRAG_OVERSCROLL}
          onCollapse={() => {
            pendingScopeFocusRef.current = 'collapsed'
            setScopeCollapsed(true)
          }}
          expandThreshold={SCOPE_MAX_HEIGHT + LAYOUT_DRAG_OVERSCROLL}
          onExpand={() => setScopeFullscreen(true)}
        />
      )}
      <header className="scope-header">
        <div className="scope-heading">
          <h2>示波器</h2>
        </div>

        {scopes.length > 1 && (
          <div className="scope-tabs" role="tablist" aria-label="示波器选择">
            {scopes.map((scope) => (
              <button
                key={scope.id}
                type="button"
                role="tab"
                aria-selected={scope.id === activeScope?.id}
                className={`scope-tab${scope.id === activeScope?.id ? ' scope-tab-active' : ''}`}
                onClick={() => {
                  setSelectedScopeId(scope.id)
                  setSelection(null)
                }}
              >
                {scope.name}
              </button>
            ))}
          </div>
        )}

        <div className="scope-channels" aria-label="已连接通道">
          {series.map((entry) => {
            const hidden = hiddenChannels.has(entry.key)
            return (
              <button
                className={`channel-chip channel-chip-toggle${hidden ? ' channel-chip-off' : ''}`}
                key={entry.key}
                type="button"
                aria-pressed={!hidden}
                title={`${hidden ? '显示' : '关闭'}通道：${entry.label}`}
                onClick={() => toggleChannel(entry.key)}
              >
                <span
                  className="channel-dot"
                  style={{ background: entry.color }}
                  aria-hidden="true"
                />
                {entry.label}
              </button>
            )
          })}
          {series.length === 0 && <span className="muted">无通道</span>}
        </div>
        <button
          type="button"
          className="panel-collapse-btn"
          aria-label={isScopeFullscreen ? '退出全屏示波器' : '全屏示波器'}
          title={isScopeFullscreen ? '退出全屏（Esc）' : '全屏示波器'}
          onClick={() => setScopeFullscreen((previous) => !previous)}
        >
          <span aria-hidden="true">{isScopeFullscreen ? '⤡' : '⤢'}</span>
        </button>
        <button
          ref={collapseButtonRef}
          type="button"
          className="panel-collapse-btn scope-collapse-btn"
          aria-label="折叠示波器面板"
          title="折叠示波器面板"
          onClick={() => {
            pendingScopeFocusRef.current = 'collapsed'
            setScopeFullscreen(false)
            setScopeCollapsed(true)
          }}
        >
          <span aria-hidden="true">»</span>
        </button>
      </header>

      <div className="scope-toolbar">
        <ScopeToolGroup
          id="display"
          label="显示"
          expanded={expandedGroup === 'display'}
          onToggle={toggleGroup}
          onCollapse={collapseGroup}
        >
          <label className="scope-control">
            <span>时基</span>
            <ScopeNumberInput
              value={timeWindow * 1000}
              ariaLabel="时基"
              min={0.1}
              max={5000}
              step={0.1}
              suffix="ms"
              onCommit={(value) => {
                const seconds = value / 1000
                if (seconds >= 0.0001 && seconds <= 5) {
                  updateScopeParam({ timeWindow: seconds })
                }
              }}
            />
          </label>
          <label className="scope-control" title="鼠标滚轮可直接调节 Y 倍率">
            <span>Y 倍率</span>
            <ScopeNumberInput
              value={yScale}
              ariaLabel="Y 倍率"
              min={0.05}
              step={0.1}
              suffix="×"
              onCommit={(value) => {
                if (value > 0) {
                  setYScale(value)
                }
              }}
            />
          </label>
        </ScopeToolGroup>

        <ScopeToolGroup
          id="trigger"
          label="触发"
          expanded={expandedGroup === 'trigger'}
          onToggle={toggleGroup}
          onCollapse={collapseGroup}
        >
          <label className="scope-control">
            <span>模式</span>
            <select
              className="scope-select"
              aria-label="触发模式"
              value={triggerMode}
              onChange={(event) =>
                updateScopeParam({ triggerMode: event.target.value as TriggerMode })
              }
            >
              <option value="auto">Auto</option>
              <option value="normal">Normal</option>
              <option value="free">Free</option>
            </select>
          </label>
          <label className="scope-control">
            <span>边沿</span>
            <select
              className="scope-select"
              aria-label="触发边沿"
              value={triggerEdge}
              disabled={triggerMode === 'free'}
              onChange={(event) =>
                updateScopeParam({ triggerEdge: event.target.value as TriggerEdge })
              }
            >
              <option value="rising">上升</option>
              <option value="falling">下降</option>
            </select>
          </label>
          <label className="scope-control">
            <span>电平</span>
            <ScopeNumberInput
              value={triggerLevel}
              ariaLabel="触发电平"
              step={0.1}
              disabled={triggerMode === 'free'}
              onCommit={(value) => updateScopeParam({ triggerLevel: value })}
            />
          </label>
          <label className="scope-control">
            <span>源</span>
            <select
              className="scope-select"
              aria-label="触发源"
              value={triggerSourceKey ?? ''}
              disabled={series.length === 0 || triggerMode === 'free'}
              onChange={(event) => updateScopeParam({ triggerSource: event.target.value || '' })}
            >
              {series.map((entry) => (
                <option key={entry.key} value={entry.key}>
                  {entry.label}
                </option>
              ))}
            </select>
          </label>
          <label className="scope-control">
            <span>Holdoff</span>
            <ScopeNumberInput
              value={Number((triggerHoldoff * 1000).toFixed(3))}
              ariaLabel="触发 Holdoff"
              min={0}
              step={0.1}
              suffix="ms"
              disabled={triggerMode === 'free'}
              onCommit={(value) => {
                const seconds = value / 1000
                if (seconds >= 0) {
                  updateScopeParam({ triggerHoldoff: seconds })
                }
              }}
            />
          </label>
          <label className="scope-control">
            <span>预触发</span>
            <ScopeNumberInput
              value={Number((triggerPreFraction * 100).toFixed(2))}
              ariaLabel="预触发比例"
              min={0}
              max={99}
              step={5}
              suffix="%"
              disabled={triggerMode === 'free'}
              onCommit={(value) => {
                const fraction = value / 100
                if (fraction >= 0 && fraction <= 0.99) {
                  updateScopeParam({ triggerPreFraction: fraction })
                }
              }}
            />
          </label>
          <span className="scope-trigger-status-wrap">
            <span className="scope-trigger-status-label">状态</span>
            <span className={`scope-trigger-status scope-trigger-status-${triggerStatusTone}`}>
              <i className="scope-trigger-status-dot" aria-hidden="true" />
              {triggerStatus}
            </span>
          </span>
        </ScopeToolGroup>

        <ScopeToolGroup
          id="cursor"
          label="游标"
          expanded={expandedGroup === 'cursor'}
          onToggle={toggleGroup}
          onCollapse={collapseGroup}
        >
          <label className="scope-control">
            <span>吸附</span>
            <select
              className="scope-select"
              aria-label="游标吸附"
              value={snapMode}
              onChange={(event) => {
                const next = event.target.value
                if (isSnapMode(next)) {
                  setSnapMode(next)
                }
              }}
            >
              <option value="off">关闭</option>
              <option value="sample">采样点</option>
              <option value="zero">过零点</option>
              <option value="extrema">极值</option>
            </select>
          </label>
          {snapMode !== 'off' && visibleSeries.length > 1 && (
            <label className="scope-control">
              <span>基准</span>
              <select
                className="scope-select"
                aria-label="吸附通道"
                value={snapChannelKeyResolved}
                onChange={(event) => setSnapChannelKey(event.target.value)}
              >
                {visibleSeries.map((entry) => (
                  <option key={entry.key} value={entry.key}>
                    {entry.label}
                  </option>
                ))}
              </select>
            </label>
          )}
        </ScopeToolGroup>

        <ScopeToolGroup
          id="measure"
          label="测量与分析"
          expanded={expandedGroup === 'measure'}
          onToggle={toggleGroup}
          onCollapse={collapseGroup}
        >
          <button
            className="btn btn-small"
            type="button"
            disabled={!activeScope}
            onClick={openMeasureDialog}
          >
            测量
          </button>
        </ScopeToolGroup>

        <ScopeToolGroup
          id="export"
          label="导出"
          expanded={expandedGroup === 'export'}
          onToggle={toggleGroup}
          onCollapse={collapseGroup}
        >
          <button
            className="btn btn-small"
            type="button"
            disabled={!activeScope || !hasData}
            onClick={handleExportPng}
          >
            导出 PNG
          </button>
          <button
            className="btn btn-small"
            type="button"
            disabled={!activeScope || !hasData}
            onClick={() => void handleExport()}
          >
            导出 CSV
          </button>
        </ScopeToolGroup>
      </div>

      <div className="scope-plot" ref={plotRef}>
        {activeScope && visibleSeries.length > 0 ? (
          <UPlotChart
            ref={chartRef}
            series={visibleSeries}
            time={chartData.time}
            channels={chartData.channels}
            paused={chartData.waitingTrigger}
            yScale={yScale}
            snapMode={snapMode}
            snapChannelIndex={snapChannelIndex}
            tickRate={project.global.tickRate}
            selection={selection}
            onSelectionChange={setSelection}
            onExportSelection={handleExportSelection}
            showTriggerMarker={triggerMarkerVisible}
            triggerMarkerFraction={triggerPreFraction}
          />
        ) : (
          <div className="scope-empty">
            {activeScope ? '所有通道已关闭' : '从元件库添加示波器并连接通道'}
          </div>
        )}
        {activeScope && visibleSeries.length > 0 && !hasData && (
          <div className="scope-empty scope-empty-overlay">
            {chartData.waitingTrigger
              ? `等待触发 · 电平 ${triggerLevel} · ${triggerEdge === 'rising' ? '上升沿' : '下降沿'}`
              : '运行仿真后在此显示波形'}
          </div>
        )}
      </div>

      {measureSnapshot && (
        <MeasureDialog snapshot={measureSnapshot} onClose={() => setMeasureSnapshot(null)} />
      )}
    </section>
  )
}
