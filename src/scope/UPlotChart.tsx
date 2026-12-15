import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import uPlot from 'uplot'
import { useThemeStore } from '../store/themeStore'
import { formatAxisTick } from './axisFormat'
import { computeSelection, interpolateSample, type SelectionResult } from './scopeAnalysis'
import { formatFrequency, formatTime, formatValue } from './scopeFormat'

export interface ScopeSeries {
  key: string
  label: string
  color: string
}

interface UPlotChartProps {
  series: ScopeSeries[]
  time: number[]
  channels: number[][]
  paused: boolean
  yScale: number
}

interface HoverPoint {
  /** 相对绘图区宽度的比例 0..1 */
  u: number
  /** 相对绘图区高度的比例 0..1 */
  v: number
}

interface SelectionRange {
  startTime: number
  endTime: number
}

interface SelectionFractions {
  left: number
  right: number
}

const DRAG_THRESHOLD_PX = 3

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

export default function UPlotChart({ series, time, channels, paused, yScale }: UPlotChartProps) {
  const stageRef = useRef<HTMLDivElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const overlayRef = useRef<HTMLDivElement>(null)
  const plotRef = useRef<uPlot | null>(null)
  const dataRef = useRef({ time, channels })
  const dragRef = useRef<{
    pointerId: number
    startU: number
    startTime: number
    moved: boolean
  } | null>(null)
  const theme = useThemeStore((state) => state.theme)
  const lightTheme = theme === 'light'

  const [hoverPoint, setHoverPoint] = useState<HoverPoint | null>(null)
  const [selection, setSelection] = useState<SelectionRange | null>(null)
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

  const hover = useMemo(() => {
    if (!hoverPoint || !timeRange || !valueRange || time.length === 0) return null
    const timeAtCursor = timeRange[0] + hoverPoint.u * (timeRange[1] - timeRange[0])
    const yAtCursor = valueRange[1] - hoverPoint.v * (valueRange[1] - valueRange[0])
    return {
      ...hoverPoint,
      time: timeAtCursor,
      yValue: yAtCursor,
      values: channels.map((channel) => interpolateSample(time, channel, timeAtCursor)),
    }
  }, [channels, hoverPoint, time, timeRange, valueRange])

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

  const timeAtU = (u: number, range: [number, number] | null): number | null => {
    if (!range) return null
    return range[0] + u * (range[1] - range[0])
  }

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    const point = pointFromEvent(event)
    if (!point) return
    const startTime = timeAtU(point.u, timeRange)
    if (startTime == null) return
    event.preventDefault()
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
      const endTime = timeAtU(point.u, timeRange)
      if (endTime != null) {
        setSelection({ startTime: drag.startTime, endTime })
      }
    }
  }

  const finishDrag = (event: React.PointerEvent<HTMLDivElement>, cancelled: boolean) => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    const point = pointFromEvent(event)
    const rect = event.currentTarget.getBoundingClientRect()
    const movedPx = point ? Math.abs(point.u - drag.startU) * rect.width : 0

    if (!cancelled && drag.moved && point) {
      const endTime = timeAtU(point.u, timeRange)
      if (endTime != null && movedPx >= DRAG_THRESHOLD_PX) {
        setSelection({ startTime: drag.startTime, endTime })
      }
    }
    if (cancelled) {
      setSelection(null)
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

  const clearSelection = () => {
    setSelection(null)
  }

  return (
    <div ref={stageRef} className="scope-chart-stage">
      <div ref={containerRef} className="scope-chart" />
      <div
        ref={overlayRef}
        className="scope-cursor-layer"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={(event) => finishDrag(event, false)}
        onPointerCancel={(event) => finishDrag(event, true)}
        onPointerLeave={handlePointerLeave}
        onDoubleClick={(event) => {
          event.preventDefault()
          clearSelection()
        }}
      >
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
                <button
                  type="button"
                  className="scope-selection-clear"
                  aria-label="清除游标区间"
                  onPointerDown={(event) => event.stopPropagation()}
                  onClick={clearSelection}
                >
                  清除
                </button>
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
                        <b>{change}</b>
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
              </div>
            )}
          </>
        )}
      </div>
    </div>
  )
}
