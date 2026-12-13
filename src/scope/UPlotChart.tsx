import { useEffect, useRef } from 'react'
import uPlot from 'uplot'
import { useThemeStore } from '../store/themeStore'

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

export default function UPlotChart({ series, time, channels, paused, yScale }: UPlotChartProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const plotRef = useRef<uPlot | null>(null)
  const dataRef = useRef({ time, channels })
  const theme = useThemeStore((state) => state.theme)
  const lightTheme = theme === 'light'

  useEffect(() => {
    dataRef.current = { time, channels }
  }, [time, channels])

  useEffect(() => {
    const container = containerRef.current
    if (!container) {
      return
    }

    const width = Math.max(200, container.clientWidth)
    const height = Math.max(80, container.clientHeight - 24)
    const initial = dataRef.current

    const chart = new uPlot(
      {
        width,
        height,
        padding: [8, 10, 4, 6],
        legend: { show: true, live: true },
        cursor: { drag: { x: true, y: false, setScale: false } },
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

    // uPlot 的图例高度不包含在 height 选项里；把它从画布高度中扣除，
    // 避免图例溢出 scope-panel 覆盖底部信息条。
    const fit = () => {
      const nextWidth = Math.max(200, container.clientWidth)
      chart.setSize({ width: nextWidth, height: chart.height })
      const legend = container.querySelector<HTMLElement>('.u-legend')
      const legendHeight = legend?.offsetHeight ?? 0
      const nextHeight = Math.max(80, container.clientHeight - legendHeight)
      chart.setSize({ width: nextWidth, height: nextHeight })
    }
    const frame = requestAnimationFrame(fit)
    const observer = new ResizeObserver(fit)
    observer.observe(container)

    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
      chart.destroy()
      plotRef.current = null
    }
  }, [series, lightTheme, yScale])

  useEffect(() => {
    const chart = plotRef.current
    if (!chart || paused) {
      return
    }
    chart.setData([time, ...channels])
  }, [time, channels, paused])

  return <div ref={containerRef} className="scope-chart" />
}
