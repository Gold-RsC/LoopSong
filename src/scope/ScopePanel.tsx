import { useMemo, useRef, useState } from 'react'
import { getBlockDefinition } from '../blocks/catalog'
import { getEngineScopeCsv, updateEngineParams } from '../engine/client'
import type { ScopeFrame } from '../engine/types'
import { useEngineStore } from '../store/engineStore'
import { downloadText } from '../store/persistence'
import { useProjectStore } from '../store/projectStore'
import { useThemeStore } from '../store/themeStore'
import { useUiStore } from '../store/uiStore'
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

export default function ScopePanel() {
  const project = useProjectStore((state) => state.project)
  const updateBlockParams = useProjectStore((state) => state.updateBlockParams)
  const frames = useEngineStore((state) => state.scopeFrames)
  const running = useEngineStore((state) => state.status.running)
  const scopePaused = useEngineStore((state) => state.scopePaused)
  const setScopePaused = useEngineStore((state) => state.setScopePaused)
  const pushNotice = useUiStore((state) => state.pushNotice)
  const theme = useThemeStore((state) => state.theme)
  const channelColors = theme === 'light' ? LIGHT_CHANNEL_COLORS : DARK_CHANNEL_COLORS
  const [selectedScopeId, setSelectedScopeId] = useState<string | null>(null)
  const [hiddenChannels, setHiddenChannels] = useState<Set<string>>(new Set())
  const [yScale, setYScale] = useState(1)
  const [frozenFrames, setFrozenFrames] = useState<Record<string, ScopeFrame>>({})
  const [snapMode, setSnapMode] = useState<SnapMode>('off')
  const [snapChannelKey, setSnapChannelKey] = useState('')
  const [selection, setSelection] = useState<ScopeSelectionRange | null>(null)
  const [measureSnapshot, setMeasureSnapshot] = useState<ScopeMeasureSnapshot | null>(null)
  const chartRef = useRef<UPlotChartHandle>(null)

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

  const series = useMemo<ScopeSeries[]>(() => {
    if (!activeScope) {
      return []
    }
    const definition = getBlockDefinition('scope')
    const order = new Map(definition?.inputs.map((port, index) => [port.id, index]) ?? [])
    const connections = project.connections
      .filter((connection) => connection.to.blockId === activeScope.id)
      .sort((left, right) => (order.get(left.to.port) ?? 99) - (order.get(right.to.port) ?? 99))

    return connections.map((connection, index) => {
      const source = project.blocks.find((block) => block.id === connection.from.blockId)
      return {
        key: connection.to.port,
        label: `${source?.name ?? '?'} · ${connection.from.port}`,
        color: channelColors[index % channelColors.length],
      }
    })
  }, [activeScope, channelColors, project.blocks, project.connections])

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
  const displayedFrame =
    scopePaused && activeScope ? (frozenFrames[activeScope.id] ?? frame) : frame

  const chartData = useMemo(() => {
    if (!displayedFrame) {
      return {
        time: [] as number[],
        channels: visibleSeries.map(() => [] as number[]),
        waitingTrigger: false,
      }
    }
    const byPort = new Map(displayedFrame.channels.map((channel) => [channel.portId, channel.data]))
    return {
      time: Array.from(displayedFrame.time),
      channels: visibleSeries.map((entry) => {
        const data = byPort.get(entry.key)
        return data ? Array.from(data) : []
      }),
      waitingTrigger: triggerMode === 'normal' && !displayedFrame.triggered,
    }
  }, [displayedFrame, triggerMode, visibleSeries])

  const hasData = chartData.time.length > 0
  const timeWindow = Number(activeScope?.params.timeWindow ?? 0.02)
  const triggerMarkerVisible =
    Boolean(activeScope) &&
    triggerMode !== 'free' &&
    Boolean(displayedFrame?.triggered) &&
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

  return (
    <section className="scope-panel" aria-label="示波器">
      <header className="scope-header">
        <div className="scope-heading">
          <h2>示波器</h2>
          <span className="badge">{running ? '采样中' : hasData ? '已暂停' : '待运行'}</span>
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
      </header>

      <div className="scope-toolbar">
        <section className="scope-tool-group" aria-label="显示">
          <span className="scope-tool-group-label">显示</span>
          <div className="scope-tool-group-items">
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
            <label className="scope-control">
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
            <button
              className="btn btn-small"
              type="button"
              disabled={!activeScope}
              onClick={() => {
                if (!scopePaused && activeScope && frame) {
                  setFrozenFrames((previous) => ({
                    ...previous,
                    [activeScope.id]: frame,
                  }))
                }
                setScopePaused(!scopePaused)
              }}
            >
              {scopePaused ? '继续显示' : '暂停显示'}
            </button>
          </div>
        </section>

        <section className="scope-tool-group" aria-label="触发">
          <span className="scope-tool-group-label">触发</span>
          <div className="scope-tool-group-items">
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
            <span className="scope-trigger-status-wrap">
              <span className="scope-trigger-status-label">状态</span>
              <span className={`scope-trigger-status scope-trigger-status-${triggerStatusTone}`}>
                <i className="scope-trigger-status-dot" aria-hidden="true" />
                {triggerStatus}
              </span>
            </span>
          </div>
        </section>

        <section className="scope-tool-group" aria-label="游标">
          <span className="scope-tool-group-label">游标</span>
          <div className="scope-tool-group-items">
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
          </div>
        </section>

        <section className="scope-tool-group" aria-label="测量与分析">
          <span className="scope-tool-group-label">测量与分析</span>
          <div className="scope-tool-group-items">
            <button
              className="btn btn-small"
              type="button"
              disabled={!activeScope}
              onClick={openMeasureDialog}
            >
              测量
            </button>
          </div>
        </section>

        <section className="scope-tool-group" aria-label="导出">
          <span className="scope-tool-group-label">导出</span>
          <div className="scope-tool-group-items">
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
          </div>
        </section>
      </div>

      <div className="scope-plot">
        {activeScope && visibleSeries.length > 0 ? (
          <UPlotChart
            ref={chartRef}
            series={visibleSeries}
            time={chartData.time}
            channels={chartData.channels}
            paused={scopePaused || chartData.waitingTrigger}
            yScale={yScale}
            snapMode={snapMode}
            snapChannelIndex={snapChannelIndex}
            tickRate={project.global.tickRate}
            selection={selection}
            onSelectionChange={setSelection}
            onExportSelection={handleExportSelection}
            showTriggerMarker={triggerMarkerVisible}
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
