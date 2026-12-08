import { useMemo, useState } from 'react'
import { getBlockDefinition } from '../blocks/catalog'
import { getEngineScopeCsv, updateEngineParams } from '../engine/client'
import { useEngineStore } from '../store/engineStore'
import { downloadText } from '../store/persistence'
import { useProjectStore } from '../store/projectStore'
import { useThemeStore } from '../store/themeStore'
import { useUiStore } from '../store/uiStore'
import UPlotChart, { type ScopeSeries } from './UPlotChart'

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

const TIME_WINDOW_OPTIONS = [0.002, 0.005, 0.01, 0.02, 0.04, 0.1, 0.2]
const Y_SCALE_OPTIONS = [0.5, 1, 2, 5, 10]

type TriggerMode = 'auto' | 'normal' | 'free'
type TriggerEdge = 'rising' | 'falling'

function formatWindow(seconds: number): string {
  const ms = seconds * 1000
  return `${ms < 10 ? ms.toFixed(1) : ms.toFixed(0)} ms`
}

function findTriggerIndex(data: ArrayLike<number>, level: number, edge: TriggerEdge): number {
  for (let index = data.length - 1; index > 0; index -= 1) {
    const previous = data[index - 1]
    const current = data[index]
    if (edge === 'rising' && previous < level && current >= level) {
      return index
    }
    if (edge === 'falling' && previous > level && current <= level) {
      return index
    }
  }
  return -1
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
  const [triggerMode, setTriggerMode] = useState<TriggerMode>('auto')
  const [triggerEdge, setTriggerEdge] = useState<TriggerEdge>('rising')
  const [triggerLevel, setTriggerLevel] = useState(0)
  const [triggerPort, setTriggerPort] = useState<string | null>(null)

  const scopes = useMemo(
    () => project.blocks.filter((block) => block.type === 'scope'),
    [project.blocks],
  )

  const activeScope = scopes.find((scope) => scope.id === selectedScopeId) ?? scopes[0]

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

  const triggerSourceKey =
    triggerPort && series.some((entry) => entry.key === triggerPort)
      ? triggerPort
      : (series[0]?.key ?? null)

  const frame = activeScope
    ? frames.find((candidate) => candidate.scopeId === activeScope.id)
    : undefined

  const chartData = useMemo(() => {
    if (!frame) {
      return {
        time: [] as number[],
        channels: [] as number[][],
        waitingTrigger: false,
      }
    }
    const byPort = new Map(frame.channels.map((channel) => [channel.portId, channel.data]))
    const total = frame.time.length
    let start = 0
    let end = total
    let waitingTrigger = false

    if (triggerMode !== 'free' && triggerSourceKey) {
      const triggerData = byPort.get(triggerSourceKey)
      const triggerIndex = triggerData
        ? findTriggerIndex(triggerData, triggerLevel, triggerEdge)
        : -1
      if (triggerIndex >= 0) {
        const half = Math.max(1, Math.floor(total * 0.35))
        start = Math.max(0, triggerIndex - half)
        end = Math.min(total, start + total)
        start = Math.max(0, end - total)
      } else if (triggerMode === 'normal') {
        waitingTrigger = true
        start = 0
        end = 0
      }
    }

    return {
      time: Array.from(frame.time.slice(start, end)),
      channels: visibleSeries.map((entry) => {
        const data = byPort.get(entry.key)
        return data ? Array.from(data.slice(start, end)) : []
      }),
      waitingTrigger,
    }
  }, [frame, triggerEdge, triggerLevel, triggerMode, triggerSourceKey, visibleSeries])

  const hasData = chartData.time.length > 0
  const timeWindow = activeScope ? Number(activeScope.params.timeWindow ?? 0.02) : 0.02
  const timeWindowOptions = TIME_WINDOW_OPTIONS.includes(timeWindow)
    ? TIME_WINDOW_OPTIONS
    : [...TIME_WINDOW_OPTIONS, timeWindow].sort((left, right) => left - right)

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

  const handleTimeWindow = (value: number) => {
    if (!activeScope) {
      return
    }
    updateBlockParams(activeScope.id, { timeWindow: value })
    void updateEngineParams(activeScope.id, { timeWindow: value })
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

  const triggerStatus =
    triggerMode === 'free'
      ? '自由运行'
      : chartData.waitingTrigger
        ? '等待触发'
        : hasData
          ? triggerMode === 'normal'
            ? '已触发'
            : 'Auto'
          : '待采集'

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
                onClick={() => setSelectedScopeId(scope.id)}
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

        <div className="scope-actions">
          <button
            className="btn btn-small"
            type="button"
            disabled={!activeScope}
            onClick={() => setScopePaused(!scopePaused)}
          >
            {scopePaused ? '继续显示' : '暂停显示'}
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
      </header>

      <div className="scope-controlbar">
        <label className="scope-control">
          <span>时基</span>
          <select
            className="scope-select"
            aria-label="时基"
            value={timeWindow}
            onChange={(event) => handleTimeWindow(Number(event.target.value))}
          >
            {timeWindowOptions.map((value) => (
              <option key={value} value={value}>
                {formatWindow(value)}
              </option>
            ))}
          </select>
        </label>

        <label className="scope-control">
          <span>Y 倍率</span>
          <select
            className="scope-select"
            aria-label="Y 倍率"
            value={yScale}
            onChange={(event) => setYScale(Number(event.target.value))}
          >
            {Y_SCALE_OPTIONS.map((value) => (
              <option key={value} value={value}>
                ×{value}
              </option>
            ))}
          </select>
        </label>

        <label className="scope-control">
          <span>触发</span>
          <select
            className="scope-select"
            aria-label="触发模式"
            value={triggerMode}
            onChange={(event) => setTriggerMode(event.target.value as TriggerMode)}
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
            onChange={(event) => setTriggerEdge(event.target.value as TriggerEdge)}
          >
            <option value="rising">上升</option>
            <option value="falling">下降</option>
          </select>
        </label>

        <label className="scope-control">
          <span>电平</span>
          <input
            className="scope-select scope-number"
            type="number"
            aria-label="触发电平"
            step={0.1}
            value={triggerLevel}
            disabled={triggerMode === 'free'}
            onChange={(event) => {
              const value = Number(event.target.value)
              if (Number.isFinite(value)) {
                setTriggerLevel(value)
              }
            }}
          />
        </label>

        <label className="scope-control">
          <span>源</span>
          <select
            className="scope-select"
            aria-label="触发源"
            value={triggerSourceKey ?? ''}
            disabled={series.length === 0 || triggerMode === 'free'}
            onChange={(event) => setTriggerPort(event.target.value || null)}
          >
            {series.map((entry) => (
              <option key={entry.key} value={entry.key}>
                {entry.label}
              </option>
            ))}
          </select>
        </label>

        <span className="scope-trigger-status">{triggerStatus}</span>
      </div>

      <div className="scope-plot">
        {activeScope && visibleSeries.length > 0 ? (
          <UPlotChart
            series={visibleSeries}
            time={chartData.time}
            channels={chartData.channels}
            paused={scopePaused}
            yScale={yScale}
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
    </section>
  )
}
