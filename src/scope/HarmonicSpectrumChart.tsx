import type { HarmonicAnalysis } from './scopeAnalysis'
import type { ReadoutSeries } from './scopeExport'
import { formatFrequencyPrecise, formatSig } from './scopeFormat'

interface HarmonicSpectrumChartProps {
  series: ReadoutSeries[]
  harmonics: Array<HarmonicAnalysis | null>
  mode: 'magnitude' | 'phase'
}

const VIEW_WIDTH = 920
const VIEW_HEIGHT = 210
const MARGIN = { left: 58, right: 18, top: 16, bottom: 32 }

function niceMaximum(value: number): number {
  if (!Number.isFinite(value) || value <= 0) {
    return 1
  }
  const exponent = Math.floor(Math.log10(value))
  const power = 10 ** exponent
  const fraction = value / power
  const niceFraction = fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 5 ? 5 : 10
  return niceFraction * power
}

export default function HarmonicSpectrumChart({
  series,
  harmonics,
  mode,
}: HarmonicSpectrumChartProps) {
  let maxOrder = 1
  let maxAmplitude = 0
  for (const harmonic of harmonics) {
    if (!harmonic) continue
    maxOrder = Math.max(maxOrder, harmonic.components.length)
    for (const component of harmonic.components) {
      maxAmplitude = Math.max(maxAmplitude, component.amplitude)
    }
  }

  const plotWidth = VIEW_WIDTH - MARGIN.left - MARGIN.right
  const plotHeight = VIEW_HEIGHT - MARGIN.top - MARGIN.bottom
  const xForOrder = (order: number) => {
    if (maxOrder <= 1) {
      return MARGIN.left + plotWidth / 2
    }
    return MARGIN.left + ((order - 1) / (maxOrder - 1)) * plotWidth
  }

  const magnitudeMax = niceMaximum(maxAmplitude)
  const yMin = mode === 'phase' ? -180 : 0
  const yMax = mode === 'phase' ? 180 : magnitudeMax
  const yForValue = (value: number) => {
    const ratio = (value - yMin) / (yMax - yMin)
    return MARGIN.top + plotHeight - Math.min(1, Math.max(0, ratio)) * plotHeight
  }

  const yTicks =
    mode === 'phase'
      ? [-180, -90, 0, 90, 180]
      : [0, 0.25, 0.5, 0.75, 1].map((ratio) => ratio * magnitudeMax)
  const orders = Array.from({ length: maxOrder }, (_, index) => index + 1)

  return (
    <div className="scope-spectrum-wrap">
      <div className="scope-spectrum-legend" aria-label="频谱图例与基波频率">
        {series.map((entry, index) => {
          const harmonic = harmonics[index]
          return (
            <span className="scope-spectrum-legend-item" key={entry.key}>
              <i className="channel-dot" style={{ background: entry.color }} aria-hidden="true" />
              <span className="scope-spectrum-legend-label">{entry.label}</span>
              <span className="scope-spectrum-fundamental">
                {harmonic
                  ? `基波 ${formatFrequencyPrecise(harmonic.fundamentalHz)}`
                  : '无法估计基波'}
              </span>
            </span>
          )
        })}
      </div>
      <svg
        className="scope-spectrum-svg"
        viewBox={`0 0 ${VIEW_WIDTH} ${VIEW_HEIGHT}`}
        role="img"
        aria-label={mode === 'magnitude' ? 'FFT 幅值谱' : 'FFT 相位谱'}
      >
        {yTicks.map((tick) => {
          const y = yForValue(tick)
          return (
            <g key={tick}>
              <line
                className="scope-spectrum-grid"
                x1={MARGIN.left}
                x2={VIEW_WIDTH - MARGIN.right}
                y1={y}
                y2={y}
              />
              <text className="scope-spectrum-tick" x={MARGIN.left - 8} y={y + 4} textAnchor="end">
                {mode === 'phase' ? `${tick.toFixed(0)}°` : formatSig(tick, 3)}
              </text>
            </g>
          )
        })}
        {mode === 'phase' && (
          <line
            className="scope-spectrum-zero"
            x1={MARGIN.left}
            x2={VIEW_WIDTH - MARGIN.right}
            y1={yForValue(0)}
            y2={yForValue(0)}
          />
        )}
        {orders.map((order) => {
          const x = xForOrder(order)
          return (
            <g key={order}>
              <line
                className="scope-spectrum-grid scope-spectrum-grid-vertical"
                x1={x}
                x2={x}
                y1={MARGIN.top}
                y2={MARGIN.top + plotHeight}
              />
              <text className="scope-spectrum-tick" x={x} y={VIEW_HEIGHT - 12} textAnchor="middle">
                {order === 1 ? '1 基波' : String(order)}
              </text>
            </g>
          )
        })}

        {series.map((entry, channelIndex) => {
          const harmonic = harmonics[channelIndex]
          if (!harmonic) return null
          const color = entry.color ?? 'var(--accent)'
          let path = ''
          let penDown = false
          const points: Array<{
            order: number
            x: number
            y: number
            component: NonNullable<HarmonicAnalysis['components'][number]>
          }> = []
          for (const component of harmonic.components) {
            const value = mode === 'magnitude' ? component.amplitude : component.phaseDeg
            const x = xForOrder(component.order)
            const y = yForValue(value)
            if (!penDown) {
              path += `M ${x.toFixed(2)} ${y.toFixed(2)}`
              penDown = true
            } else {
              path += ` L ${x.toFixed(2)} ${y.toFixed(2)}`
            }
            points.push({ order: component.order, x, y, component })
          }
          return (
            <g key={entry.key}>
              {path && <path className="scope-spectrum-line" d={path} fill="none" stroke={color} />}
              {points.map(({ order, x, y, component }) => (
                <circle
                  key={order}
                  className="scope-spectrum-point"
                  cx={x}
                  cy={y}
                  r={3.2}
                  fill={color}
                >
                  <title>
                    {`${entry.label} · ${order === 1 ? '基波 (1 次)' : `${order} 次`} · ${formatFrequencyPrecise(component.frequencyHz)} · 幅值 ${formatSig(component.amplitude, 5)} · 相位 ${component.phaseDeg.toFixed(1)}°`}
                  </title>
                </circle>
              ))}
            </g>
          )
        })}
      </svg>
      <div className="scope-spectrum-axis-caption">
        {mode === 'magnitude' ? '纵轴：谐波幅值（线性刻度）' : '纵轴：相位角（度，相对窗口起点）'}
        <span>·</span>
        <span>横轴：谐波次数</span>
      </div>
    </div>
  )
}
