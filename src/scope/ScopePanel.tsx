import { useMemo, useState } from 'react'
import { getBlockDefinition } from '../blocks/catalog'
import { getEngineScopeCsv } from '../engine/client'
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

export default function ScopePanel() {
  const project = useProjectStore((state) => state.project)
  const frames = useEngineStore((state) => state.scopeFrames)
  const running = useEngineStore((state) => state.status.running)
  const scopePaused = useEngineStore((state) => state.scopePaused)
  const setScopePaused = useEngineStore((state) => state.setScopePaused)
  const pushNotice = useUiStore((state) => state.pushNotice)
  const theme = useThemeStore((state) => state.theme)
  const channelColors = theme === 'light' ? LIGHT_CHANNEL_COLORS : DARK_CHANNEL_COLORS
  const [selectedScopeId, setSelectedScopeId] = useState<string | null>(null)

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

  const frame = activeScope
    ? frames.find((candidate) => candidate.scopeId === activeScope.id)
    : undefined

  const chartData = useMemo(() => {
    if (!frame) {
      return { time: [] as number[], channels: [] as number[][] }
    }
    const byPort = new Map(frame.channels.map((channel) => [channel.portId, channel.data]))
    return {
      time: Array.from(frame.time),
      channels: series.map((entry) => Array.from(byPort.get(entry.key) ?? [])),
    }
  }, [frame, series])

  const hasData = chartData.time.length > 0
  const timeWindow = activeScope ? Number(activeScope.params.timeWindow ?? 0.02) : 0.02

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
          {series.map((entry) => (
            <span className="channel-chip" key={entry.key} title={entry.label}>
              <span
                className="channel-dot"
                style={{ background: entry.color }}
                aria-hidden="true"
              />
              {entry.label}
            </span>
          ))}
        </div>

        <div className="scope-actions">
          <span className="muted">时间窗 {(timeWindow * 1000).toFixed(1)} ms</span>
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

      <div className="scope-plot">
        {activeScope ? (
          <UPlotChart
            series={series}
            time={chartData.time}
            channels={chartData.channels}
            paused={scopePaused}
          />
        ) : (
          <div className="scope-empty">从元件库添加示波器并连接通道</div>
        )}
        {activeScope && !hasData && (
          <div className="scope-empty scope-empty-overlay">运行仿真后在此显示波形</div>
        )}
      </div>
    </section>
  )
}
