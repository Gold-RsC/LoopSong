import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react'
import uPlot from 'uplot'
import { useThemeStore } from '../store/themeStore'
import { formatAxisTick } from './axisFormat'
import {
  computeSelection,
  findNearestSampleIndex,
  getSnapCandidates,
  interpolateSample,
  snapCursorTime,
  type SelectionResult,
  type SnapMode,
} from './scopeAnalysis'
import { formatHoverSummary, formatSelectionSummary } from './scopeExport'
import { formatFrequency, formatTime, formatValue } from './scopeFormat'

export interface ScopeSeries {
  key: string
  label: string
  color: string
}

export interface ScopeSelectionRange {
  startTime: number
  endTime: number
}

export interface UPlotChartHandle {
  exportPng: () => string | null
  getReadoutText: () => string | null
}

interface UPlotChartProps {
  series: ScopeSeries[]
  time: number[]
  channels: number[][]
  paused: boolean
  yScale: number
  snapMode: SnapMode
  snapChannelIndex: number
  tickRate: number
  selection: ScopeSelectionRange | null
  onSelectionChange: (selection: ScopeSelectionRange | null) => void
  onCopyText?: (text: string, successMessage?: string) => void
  onExportSelection?: () => void
  showTriggerMarker: boolean
}

interface HoverPoint {
  /** 相对绘图区宽度的比例 0..1 */
  u: number
  /** 相对绘图区高度的比例 0..1 */
  v: number
}

interface SelectionFractions {
  left: number
  right: number
}

interface HoverInfo {
  u: number
  v: number
  time: number
  yValue: number
  values: Array<number | null>
  sampleIndex: number
  tick: number
}

const DRAG_THRESHOLD_PX = 3
const EMPTY_VALUES: number[] = []

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.min(1, Math.max(0, value))
}

/** 与 uPlot 的 x 自动范围一致：首尾采样时刻构成线性时间轴。 */
function computeTimeRange(time: number[]): [number, number] | null {
  if (time.length < 2) return null
  const start = time[0]
  const end = time[time.length - 1]
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return null
  return [start, end]
}

/** 与 uPlot 的 y 轴 range 回调保持同一公式，用于鼠标坐标与曲线插值换算。 */
function computeValueRange(channels: number[][], yScale: number): [number, number] | null {
  let min = Number.POSITIVE_INFINITY
  let max = Number.NEGATIVE_INFINITY
  for (const channel of channels) {
    for (let index = 0; index < channel.length; index += 1) {
      const value = channel[index]
      if (!Number.isFinite(value)) continue
      if (value < min) min = value
      if (value > max) max = value
    }
  }
  if (!Number.isFinite(min) || !Number.isFinite(max)) return null
  const center = (min + max) / 2
  const half = Math.max((max - min) / 2, 1e-9) * yScale
  return [center - half, center + half]
}

function pointFromEvent(event: React.PointerEvent<HTMLDivElement>): HoverPoint | null {
  const rect = event.currentTarget.getBoundingClientRect()
  if (rect.width <= 0 || rect.height <= 0) return null
  return {
    u: clamp01((event.clientX - rect.left) / rect.width),
    v: clamp01((event.clientY - rect.top) / rect.height),
  }
}

function readCssColor(name: string, fallback: string): string {
  if (typeof window === 'undefined') return fallback
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim()
  return value || fallback
}

function drawTextPanel(
  context: CanvasRenderingContext2D,
  lines: string[],
  preferredX: number,
  preferredY: number,
  plotLeft: number,
  plotTop: number,
  plotWidth: number,
  plotHeight: number,
  scale: number,
  lightTheme: boolean,
): void {
  if (lines.length === 0) return
  const fontSize = 11 * scale
  context.font = `${fontSize}px ui-monospace, "Cascadia Mono", Consolas, monospace`
  context.textBaseline = 'top'
  const lineHeight = 15 * scale
  const padding = 6 * scale
  let textWidth = 0
  for (const line of lines) {
    textWidth = Math.max(textWidth, context.measureText(line).width)
  }
  const width = Math.min(textWidth + padding * 2, plotWidth - padding * 2)
  const height = lines.length * lineHeight + padding * 2
  let x = preferredX
  let y = preferredY
  if (x + width > plotLeft + plotWidth) {
    x = plotLeft + plotWidth - width - padding
  }
  if (x < plotLeft + padding) {
    x = plotLeft + padding
  }
  if (y + height > plotTop + plotHeight) {
    y = plotTop + plotHeight - height - padding
  }
  if (y < plotTop + padding) {
    y = plotTop + padding
  }
  context.fillStyle = lightTheme ? 'rgba(255, 255, 255, 0.94)' : 'rgba(21, 26, 33, 0.94)'
  context.strokeStyle = lightTheme ? '#b7c5d6' : '#364152'
  context.lineWidth = Math.max(1, scale)
  context.beginPath()
  context.roundRect(x, y, width, height, 5 * scale)
  context.fill()
  context.stroke()
  context.fillStyle = lightTheme ? '#16202c' : '#e8ecf3'
  lines.forEach((line, index) => {
    context.fillText(line, x + padding, y + padding + index * lineHeight, width - padding * 2)
  })
}

const UPlotChart = forwardRef<UPlotChartHandle, UPlotChartProps>(function UPlotChart(
  {
    series,
    time,
    channels,
    paused,
    yScale,
    snapMode,
    snapChannelIndex,
    tickRate,
    selection,
    onSelectionChange,
    onCopyText,
    onExportSelection,
    showTriggerMarker,
  },
  ref,
) {
  const stageRef = useRef<HTMLDivElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const overlayRef = useRef<HTMLDivElement>(null)
  const plotRef = useRef<uPlot | null>(null)
  const dataRef = useRef({ time, channels })
  const lastHoverRef = useRef<HoverInfo | null>(null)
  const dragRef = useRef<{
    pointerId: number
    startU: number
    startTime: number
    moved: boolean
  } | null>(null)
  const theme = useThemeStore((state) => state.theme)
  const lightTheme = theme === 'light'

  const [hoverPoint, setHoverPoint] = useState<HoverPoint | null>(null)
  const [isDragging, setIsDragging] = useState(false)

  const syncOverlayBox = useCallback(() => {
    const chart = plotRef.current
    const layer = overlayRef.current
    const stage = stageRef.current
    if (!chart || !layer || !stage) return
    const overRect = chart.over.getBoundingClientRect()
    const stageRect = stage.getBoundingClientRect()
    if (overRect.width <= 0 || overRect.height <= 0) return
    layer.style.display = 'block'
    layer.style.left = `${overRect.left - stageRect.left}px`
    layer.style.top = `${overRect.top - stageRect.top}px`
    layer.style.width = `${overRect.width}px`
    layer.style.height = `${overRect.height}px`
  }, [])

  // 先同步最新数据引用，保证随后重建图表时使用当前帧。
  useEffect(() => {
    dataRef.current = { time, channels }
  }, [time, channels])

  useEffect(() => {
    const container = containerRef.current
    if (!container) {
      return
    }

    const width = Math.max(200, container.clientWidth)
    const height = Math.max(80, container.clientHeight)
    const initial = dataRef.current

    const chart = new uPlot(
      {
        width,
        height,
        padding: [8, 10, 4, 6],
        legend: { show: false },
        cursor: { show: false },
        scales: {
          x: { time: false },
          y: {
            range: (_self, dataMin, dataMax) => {
              const center = (dataMin + dataMax) / 2
              const half = Math.max((dataMax - dataMin) / 2, 1e-9) * yScale
              return [center - half, center + half]
            },
          },
        },
        axes: [
          {
            stroke: lightTheme ? '#7b899b' : '#6b7688',
            grid: { stroke: lightTheme ? 'rgba(31, 120, 209, 0.1)' : 'rgba(78, 168, 255, 0.07)' },
            ticks: { stroke: lightTheme ? '#d5dfea' : '#2a3342' },
          },
          {
            stroke: lightTheme ? '#7b899b' : '#6b7688',
            grid: { stroke: lightTheme ? 'rgba(31, 120, 209, 0.1)' : 'rgba(78, 168, 255, 0.07)' },
            ticks: { stroke: lightTheme ? '#d5dfea' : '#2a3342' },
            values: (_self, splits, _axisIdx, _foundSpace, foundIncr) =>
              splits.map((value) => formatAxisTick(value, foundIncr)),
          },
        ],
        series: [
          {
            label: 't (s)',
            value: (_self, value) => (value == null ? '' : Number(value).toFixed(4)),
          },
          ...series.map((entry) => ({
            label: entry.label,
            stroke: entry.color,
            width: 1.2,
            points: { show: false },
          })),
        ],
      },
      [initial.time, ...initial.channels],
      container,
    )

    plotRef.current = chart
    syncOverlayBox()

    const observer = new ResizeObserver(() => {
      const nextWidth = Math.max(200, container.clientWidth)
      const nextHeight = Math.max(80, container.clientHeight)
      chart.setSize({ width: nextWidth, height: nextHeight })
      syncOverlayBox()
    })
    observer.observe(container)

    return () => {
      observer.disconnect()
      chart.destroy()
      plotRef.current = null
    }
  }, [series, lightTheme, yScale, syncOverlayBox])

  useEffect(() => {
    const chart = plotRef.current
    if (!chart) {
      return
    }
    if (!paused) {
      chart.setData([time, ...channels])
    }
    // uPlot 会按纵轴刻度宽度重新分配绘图区，需要在数据/尺寸更新后重新对齐游标层。
    syncOverlayBox()
  }, [time, channels, paused, syncOverlayBox])

  const timeRange = useMemo(() => computeTimeRange(time), [time])
  const valueRange = useMemo(() => computeValueRange(channels, yScale), [channels, yScale])
  const snapValues = channels[snapChannelIndex] ?? channels[0] ?? EMPTY_VALUES

  const snapCandidates = useMemo(() => {
    if (snapMode !== 'zero' && snapMode !== 'extrema') return null
    return getSnapCandidates(time, snapValues, snapMode)
  }, [snapMode, snapValues, time])

  const hover = useMemo<HoverInfo | null>(() => {
    if (!hoverPoint || !timeRange || !valueRange || time.length === 0) return null
    const rawTime = timeRange[0] + hoverPoint.u * (timeRange[1] - timeRange[0])
    const snapped = snapCursorTime(time, snapValues, rawTime, snapMode, snapCandidates ?? undefined)
    const span = timeRange[1] - timeRange[0]
    const snappedU = span > 0 ? clamp01((snapped.time - timeRange[0]) / span) : hoverPoint.u
    const yAtCursor = valueRange[1] - hoverPoint.v * (valueRange[1] - valueRange[0])
    return {
      u: snappedU,
      v: hoverPoint.v,
      time: snapped.time,
      yValue: yAtCursor,
      values: channels.map((channel) => interpolateSample(time, channel, snapped.time)),
      sampleIndex: snapped.sampleIndex,
      tick: Math.round(snapped.time * tickRate),
    }
  }, [
    channels,
    hoverPoint,
    snapCandidates,
    snapMode,
    snapValues,
    tickRate,
    time,
    timeRange,
    valueRange,
  ])

  useEffect(() => {
    if (hover) {
      lastHoverRef.current = hover
    }
  }, [hover])

  const selectionInfo: SelectionResult | null = useMemo(() => {
    if (!selection) return null
    return computeSelection(time, channels, selection.startTime, selection.endTime)
  }, [channels, selection, time])

  const selectionFractions = useMemo<SelectionFractions | null>(() => {
    if (!selectionInfo || !timeRange) return null
    const span = timeRange[1] - timeRange[0]
    const a = (selectionInfo.start - timeRange[0]) / span
    const b = (selectionInfo.end - timeRange[0]) / span
    if (b < 0 || a > 1) return null
    const left = clamp01(a)
    const right = clamp01(b)
    return right > left ? { left, right } : null
  }, [selectionInfo, timeRange])

  const resolveTimeAtU = (u: number): number | null => {
    if (!timeRange) return null
    const rawTime = timeRange[0] + u * (timeRange[1] - timeRange[0])
    return snapCursorTime(time, snapValues, rawTime, snapMode, snapCandidates ?? undefined).time
  }

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    const point = pointFromEvent(event)
    if (!point) return
    const startTime = resolveTimeAtU(point.u)
    if (startTime == null) return
    event.preventDefault()
    event.currentTarget.focus({ preventScroll: true })
    event.currentTarget.setPointerCapture(event.pointerId)
    dragRef.current = {
      pointerId: event.pointerId,
      startU: point.u,
      startTime,
      moved: false,
    }
    setIsDragging(true)
    setHoverPoint(point)
  }

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const point = pointFromEvent(event)
    if (!point) return
    setHoverPoint(point)

    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    const rect = event.currentTarget.getBoundingClientRect()
    const movedPx = Math.abs(point.u - drag.startU) * rect.width
    if (movedPx >= DRAG_THRESHOLD_PX) {
      drag.moved = true
      const endTime = resolveTimeAtU(point.u)
      if (endTime != null) {
        onSelectionChange({ startTime: drag.startTime, endTime })
      }
    }
  }

  const finishDrag = (event: React.PointerEvent<HTMLDivElement>, cancelled: boolean) => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    const point = pointFromEvent(event)
    const rect = event.currentTarget.getBoundingClientRect()
    const movedPx = point ? Math.abs(point.u - drag.startU) * rect.width : 0

    if (drag.moved) {
      if (!cancelled && point) {
        const endTime = resolveTimeAtU(point.u)
        if (endTime != null && movedPx >= DRAG_THRESHOLD_PX) {
          onSelectionChange({ startTime: drag.startTime, endTime })
        } else {
          onSelectionChange(null)
        }
      } else {
        onSelectionChange(null)
      }
    } else if (cancelled) {
      onSelectionChange(null)
    }

    dragRef.current = null
    setIsDragging(false)
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
    const inside =
      point != null &&
      event.clientX >= rect.left &&
      event.clientX <= rect.right &&
      event.clientY >= rect.top &&
      event.clientY <= rect.bottom
    setHoverPoint(inside ? point : null)
  }

  const handlePointerLeave = () => {
    if (!dragRef.current) {
      setHoverPoint(null)
    }
  }

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      onSelectionChange(null)
      return
    }
    if ((event.key === 'c' || event.key === 'C') && !event.altKey) {
      if (hover) {
        event.preventDefault()
        onCopyText?.(formatHoverSummary(hover, series), '已复制游标读数')
      }
      return
    }
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') {
      return
    }
    if (!timeRange || time.length === 0 || !hoverPoint) {
      return
    }
    event.preventDefault()
    const direction = event.key === 'ArrowRight' ? 1 : -1
    const coarse = event.shiftKey
    const baseTime = hover?.time ?? selection?.endTime ?? timeRange[0]

    if (snapMode === 'zero' || snapMode === 'extrema') {
      const candidates = snapCandidates ?? []
      if (candidates.length > 0) {
        let nearestIndex = 0
        let bestDistance = Math.abs(candidates[0] - baseTime)
        for (let index = 1; index < candidates.length; index += 1) {
          const distance = Math.abs(candidates[index] - baseTime)
          if (distance < bestDistance) {
            bestDistance = distance
            nearestIndex = index
          }
        }
        const nextIndex = Math.min(
          candidates.length - 1,
          Math.max(0, nearestIndex + direction * (coarse ? 5 : 1)),
        )
        const nextTime = candidates[nextIndex]
        const span = timeRange[1] - timeRange[0]
        setHoverPoint({
          u: span > 0 ? clamp01((nextTime - timeRange[0]) / span) : hoverPoint.u,
          v: hoverPoint.v,
        })
        return
      }
    }

    const nearestSample = findNearestSampleIndex(time, baseTime)
    const nextSample = Math.min(
      time.length - 1,
      Math.max(0, nearestSample + direction * (coarse ? 10 : 1)),
    )
    const nextTime = time[nextSample]
    if (!Number.isFinite(nextTime)) return
    const span = timeRange[1] - timeRange[0]
    setHoverPoint({
      u: span > 0 ? clamp01((nextTime - timeRange[0]) / span) : hoverPoint.u,
      v: hoverPoint.v,
    })
  }

  const buildPngDataUrl = (): string | null => {
    const chart = plotRef.current
    const stage = stageRef.current
    if (!chart || !stage) return null
    const sourceCanvas = chart.ctx.canvas
    if (!sourceCanvas || sourceCanvas.width === 0 || sourceCanvas.height === 0) return null
    const stageRect = stage.getBoundingClientRect()
    const overRect = chart.over.getBoundingClientRect()
    if (stageRect.width <= 0 || stageRect.height <= 0) return null

    const output = document.createElement('canvas')
    output.width = sourceCanvas.width
    output.height = sourceCanvas.height
    const context = output.getContext('2d')
    if (!context) return null
    const scale = output.width / stageRect.width
    const background = readCssColor('--scope-plot-bg', lightTheme ? '#fbfcfe' : '#0c1016')
    const accent = readCssColor('--accent', lightTheme ? '#1f78d1' : '#4ea8ff')
    context.fillStyle = background
    context.fillRect(0, 0, output.width, output.height)
    context.drawImage(sourceCanvas, 0, 0)

    const plotLeft = (overRect.left - stageRect.left) * scale
    const plotTop = (overRect.top - stageRect.top) * scale
    const plotWidth = overRect.width * scale
    const plotHeight = overRect.height * scale

    if (showTriggerMarker) {
      const x = plotLeft + plotWidth * 0.3
      context.save()
      context.strokeStyle = accent
      context.globalAlpha = 0.55
      context.setLineDash([4 * scale, 4 * scale])
      context.lineWidth = Math.max(1, scale)
      context.beginPath()
      context.moveTo(x, plotTop)
      context.lineTo(x, plotTop + plotHeight)
      context.stroke()
      context.restore()
      context.fillStyle = accent
      context.font = `${9 * scale}px ui-monospace, "Cascadia Mono", Consolas, monospace`
      context.textAlign = 'center'
      context.textBaseline = 'top'
      context.fillText('触发', x, plotTop + 2 * scale)
      context.textAlign = 'left'
    }

    if (hover) {
      context.save()
      context.strokeStyle = accent
      context.globalAlpha = 0.75
      context.setLineDash([4 * scale, 4 * scale])
      context.lineWidth = Math.max(1, scale)
      const x = plotLeft + hover.u * plotWidth
      const y = plotTop + hover.v * plotHeight
      context.beginPath()
      context.moveTo(x, plotTop)
      context.lineTo(x, plotTop + plotHeight)
      context.moveTo(plotLeft, y)
      context.lineTo(plotLeft + plotWidth, y)
      context.stroke()
      context.restore()
    }

    if (selectionInfo && selectionFractions) {
      const x1 = plotLeft + selectionFractions.left * plotWidth
      const x2 = plotLeft + selectionFractions.right * plotWidth
      context.fillStyle = 'rgba(78, 168, 255, 0.13)'
      context.fillRect(x1, plotTop, x2 - x1, plotHeight)
      context.save()
      context.strokeStyle = accent
      context.lineWidth = Math.max(1, scale)
      context.beginPath()
      context.moveTo(x1, plotTop)
      context.lineTo(x1, plotTop + plotHeight)
      context.moveTo(x2, plotTop)
      context.lineTo(x2, plotTop + plotHeight)
      context.stroke()
      context.restore()
      drawTextPanel(
        context,
        formatSelectionSummary(selectionInfo, series).split('\n'),
        plotLeft + 8 * scale,
        plotTop + 8 * scale,
        plotLeft,
        plotTop,
        plotWidth,
        plotHeight,
        scale,
        lightTheme,
      )
    } else if (hover) {
      const x = plotLeft + hover.u * plotWidth
      const y = plotTop + hover.v * plotHeight
      const preferredX = hover.u > 0.6 ? x - 12 * scale - 260 * scale : x + 10 * scale
      drawTextPanel(
        context,
        formatHoverSummary(hover, series).split('\n'),
        Math.max(plotLeft + 6 * scale, preferredX),
        y + 10 * scale,
        plotLeft,
        plotTop,
        plotWidth,
        plotHeight,
        scale,
        lightTheme,
      )
    }

    return output.toDataURL('image/png')
  }

  useImperativeHandle(ref, () => ({
    exportPng: () => buildPngDataUrl(),
    getReadoutText: () => {
      if (selectionInfo) {
        return formatSelectionSummary(selectionInfo, series)
      }
      const lastHover = lastHoverRef.current
      return lastHover ? formatHoverSummary(lastHover, series) : null
    },
  }))

  return (
    <div ref={stageRef} className="scope-chart-stage">
      <div ref={containerRef} className="scope-chart" />
      <div
        ref={overlayRef}
        className="scope-cursor-layer"
        tabIndex={0}
        aria-label="示波器绘图区：悬停查看读数，左右拖动框选区间，方向键微调游标，C 复制读数，Esc 清除区间"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={(event) => finishDrag(event, false)}
        onPointerCancel={(event) => finishDrag(event, true)}
        onPointerLeave={handlePointerLeave}
        onKeyDown={handleKeyDown}
        onDoubleClick={(event) => {
          event.preventDefault()
          onSelectionChange(null)
        }}
      >
        {showTriggerMarker && (
          <div className="scope-trigger-marker" style={{ left: '30%' }} aria-hidden="true">
            <span className="scope-trigger-marker-label">触发</span>
          </div>
        )}

        {selectionInfo && selectionFractions && (
          <>
            <div
              className="scope-selection-box"
              style={{
                left: `${selectionFractions.left * 100}%`,
                width: `${(selectionFractions.right - selectionFractions.left) * 100}%`,
              }}
            />
            <div
              className="scope-selection-line"
              style={{ left: `${selectionFractions.left * 100}%` }}
            />
            <div
              className="scope-selection-line"
              style={{ left: `${selectionFractions.right * 100}%` }}
            />
            <div
              className="scope-selection-tag"
              style={{ left: `${selectionFractions.left * 100}%` }}
            >
              A
            </div>
            <div
              className="scope-selection-tag scope-selection-tag-b"
              style={{ left: `${selectionFractions.right * 100}%` }}
            >
              B
            </div>
            <div className="scope-selection-readout" aria-label="游标区间测量">
              <div className="scope-selection-header">
                <span>
                  区间 A {formatTime(selectionInfo.start)} → B {formatTime(selectionInfo.end)}
                </span>
                <span className="scope-selection-actions">
                  {onCopyText && (
                    <button
                      type="button"
                      className="scope-selection-action"
                      aria-label="复制区间读数"
                      onPointerDown={(event) => event.stopPropagation()}
                      onClick={() =>
                        onCopyText(formatSelectionSummary(selectionInfo, series), '已复制区间读数')
                      }
                    >
                      复制
                    </button>
                  )}
                  {onExportSelection && (
                    <button
                      type="button"
                      className="scope-selection-action"
                      aria-label="导出区间 CSV"
                      onPointerDown={(event) => event.stopPropagation()}
                      onClick={onExportSelection}
                    >
                      导出区间
                    </button>
                  )}
                  <button
                    type="button"
                    className="scope-selection-action"
                    aria-label="清除游标区间"
                    onPointerDown={(event) => event.stopPropagation()}
                    onClick={() => onSelectionChange(null)}
                  >
                    清除
                  </button>
                </span>
              </div>
              <div className="scope-selection-metrics">
                <span>
                  Δt <b>{formatTime(selectionInfo.delta)}</b>
                </span>
                <span>
                  1/Δt <b>{formatFrequency(selectionInfo.reciprocalHz)}</b>
                </span>
              </div>
              {series.length > 0 && (
                <div className="scope-selection-channels">
                  {series.map((entry, index) => {
                    const values = selectionInfo.channels[index]
                    const change =
                      values?.change == null
                        ? '—'
                        : `${values.change > 0 ? '+' : ''}${formatValue(values.change)}`
                    return (
                      <span
                        className="scope-selection-channel"
                        key={entry.key}
                        title={`A ${formatValue(values?.start)} · B ${formatValue(values?.end)}`}
                      >
                        <i
                          className="channel-dot"
                          style={{ background: entry.color }}
                          aria-hidden="true"
                        />
                        <span className="scope-selection-channel-label">{entry.label}</span>
                        <span className="scope-selection-stats">
                          <span>
                            Δ <b>{change}</b>
                          </span>
                          <span>
                            最小 <b>{formatValue(values?.min)}</b>
                          </span>
                          <span>
                            最大 <b>{formatValue(values?.max)}</b>
                          </span>
                          <span>
                            平均 <b>{formatValue(values?.mean)}</b>
                          </span>
                          <span>
                            RMS <b>{formatValue(values?.rms)}</b>
                          </span>
                        </span>
                      </span>
                    )
                  })}
                </div>
              )}
            </div>
          </>
        )}

        {hover && (
          <>
            <div
              className="scope-crosshair scope-crosshair-x"
              style={{ left: `${hover.u * 100}%` }}
            />
            <div
              className="scope-crosshair scope-crosshair-y"
              style={{ top: `${hover.v * 100}%` }}
            />
            {!isDragging && (
              <div
                className={`scope-cursor-tooltip${hover.u > 0.6 ? ' scope-flip-x' : ''}${
                  hover.v > 0.55 ? ' scope-flip-y' : ''
                }`}
                style={{ left: `${hover.u * 100}%`, top: `${hover.v * 100}%` }}
              >
                <div className="scope-readout-row">
                  <span>t</span>
                  <b>{formatTime(hover.time)}</b>
                </div>
                <div className="scope-readout-row">
                  <span>y</span>
                  <b>{formatValue(hover.yValue)}</b>
                </div>
                {series.map((entry, index) => (
                  <div className="scope-readout-row scope-readout-channel" key={entry.key}>
                    <i
                      className="channel-dot"
                      style={{ background: entry.color }}
                      aria-hidden="true"
                    />
                    <span>{entry.label}</span>
                    <b>{formatValue(hover.values[index])}</b>
                  </div>
                ))}
                <div className="scope-readout-row scope-readout-meta">
                  <span>样本</span>
                  <b>
                    #{hover.sampleIndex} · tick {hover.tick}
                  </b>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  )
})

export default UPlotChart
