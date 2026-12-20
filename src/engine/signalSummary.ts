import { analyzeHarmonics, measureChannel, type ChannelMeasurement } from '../scope/scopeAnalysis'

export interface SignalHarmonic {
  order: number
  frequencyHz: number
  amplitude: number
  relativePercent: number | null
}

export interface SignalRmsEnvelope {
  min: number
  max: number
  mean: number
  /** (max - min) / mean * 100；mean ≤ 0 时为 null。 */
  ripplePercent: number | null
}

export interface SignalSummary extends ChannelMeasurement {
  /** 参与统计的有限采样点数。 */
  sampleCount: number
  first: number | null
  last: number | null
  change: number | null
  absoluteMax: number | null
  /** 去直流后的有效值 sqrt(max(0, rms² - mean²))。 */
  acRms: number | null
  /** 峰值因数 absoluteMax / rms。 */
  crestFactor: number | null
  frequencyMethod: 'midpoint-hysteresis'
  frequencyReliable: boolean
  /** 基于检测频率与 Hann 窗估计的 THD（%）；非周期信号为 null。 */
  thdPercent: number | null
  /** 主要谐波（不含基波，按含有率排序最多 5 项）。 */
  harmonics: SignalHarmonic[]
  /** 按基波周期滑窗的 RMS 包络；无稳定频率时为 null。 */
  rmsEnvelope: SignalRmsEnvelope | null
}

function computeRmsEnvelope(
  time: ArrayLike<number>,
  values: ArrayLike<number>,
  frequencyHz: number,
): SignalRmsEnvelope | null {
  const length = Math.min(time.length, values.length)
  if (length < 4 || !Number.isFinite(frequencyHz) || frequencyHz <= 0) {
    return null
  }
  const dt = Number(time[1]) - Number(time[0])
  if (!Number.isFinite(dt) || dt <= 0) {
    return null
  }
  const periodSamples = Math.max(1, Math.round(1 / (frequencyHz * dt)))
  if (periodSamples < 2 || periodSamples > length) {
    return null
  }
  const prefixSquares = new Float64Array(length + 1)
  const prefixCounts = new Int32Array(length + 1)
  for (let index = 0; index < length; index += 1) {
    const value = values[index]
    const finite = Number.isFinite(value)
    prefixSquares[index + 1] = prefixSquares[index] + (finite ? value * value : 0)
    prefixCounts[index + 1] = prefixCounts[index] + (finite ? 1 : 0)
  }
  let min = Number.POSITIVE_INFINITY
  let max = Number.NEGATIVE_INFINITY
  let sum = 0
  let windows = 0
  for (let start = 0; start + periodSamples <= length; start += 1) {
    const end = start + periodSamples
    if (prefixCounts[end] - prefixCounts[start] !== periodSamples) {
      continue
    }
    const rms = Math.sqrt(Math.max(0, (prefixSquares[end] - prefixSquares[start]) / periodSamples))
    if (!Number.isFinite(rms)) {
      continue
    }
    windows += 1
    sum += rms
    if (rms < min) min = rms
    if (rms > max) max = rms
  }
  if (windows === 0) {
    return null
  }
  const mean = sum / windows
  return {
    min,
    max,
    mean,
    ripplePercent: mean > 0 ? ((max - min) / mean) * 100 : null,
  }
}

/**
 * 对一段采样序列做结构化测量：复用示波器的 min/max/mean/rms 与频率估计，
 * 并补充首值、末值、变化量、AC 有效值、峰值因数、THD / 主要谐波与滑动 RMS 包络。
 * 无有限采样时各数值字段为 null。
 */
export function summarizeSignal(time: ArrayLike<number>, values: ArrayLike<number>): SignalSummary {
  const length = Math.min(time.length, values.length)
  let sampleCount = 0
  let first: number | null = null
  let last: number | null = null
  let min = Number.POSITIVE_INFINITY
  let max = Number.NEGATIVE_INFINITY
  let sum = 0
  let sumSquares = 0
  for (let index = 0; index < length; index += 1) {
    const value = values[index]
    if (!Number.isFinite(value)) {
      continue
    }
    sampleCount += 1
    if (first === null) {
      first = value
    }
    last = value
    if (value < min) min = value
    if (value > max) max = value
    sum += value
    sumSquares += value * value
  }
  const measurement = measureChannel(time, values)
  const hasValues = sampleCount > 0
  const mean = hasValues ? sum / sampleCount : null
  const rms = hasValues ? Math.sqrt(Math.max(0, sumSquares / sampleCount)) : null
  const absoluteMax = hasValues ? Math.max(Math.abs(min), Math.abs(max)) : null
  const acRms =
    rms !== null && mean !== null ? Math.sqrt(Math.max(0, rms * rms - mean * mean)) : null
  const crestFactor = absoluteMax !== null && rms !== null && rms > 0 ? absoluteMax / rms : null

  let thdPercent: number | null = null
  let harmonics: SignalHarmonic[] = []
  const frequencyHz = measurement.frequencyHz
  if (frequencyHz !== null && sampleCount >= 4) {
    const analysis = analyzeHarmonics(time, values, frequencyHz, 20)
    if (analysis) {
      thdPercent = analysis.thdPercent
      harmonics = analysis.components
        .filter((component) => component.order >= 2 && component.relativePercent !== null)
        .slice()
        .sort((left, right) => (right.relativePercent ?? 0) - (left.relativePercent ?? 0))
        .slice(0, 5)
        .map((component) => ({
          order: component.order,
          frequencyHz: component.frequencyHz,
          amplitude: component.amplitude,
          relativePercent: component.relativePercent,
        }))
    }
  }

  return {
    ...measurement,
    sampleCount,
    first,
    last,
    change: first !== null && last !== null ? last - first : null,
    absoluteMax,
    acRms,
    crestFactor,
    frequencyMethod: 'midpoint-hysteresis',
    frequencyReliable: frequencyHz !== null,
    thdPercent,
    harmonics,
    rmsEnvelope: frequencyHz !== null ? computeRmsEnvelope(time, values, frequencyHz) : null,
  }
}

export function summarizeSignals(
  time: ArrayLike<number>,
  signalValues: Record<string, ArrayLike<number>>,
): Record<string, SignalSummary> {
  const result: Record<string, SignalSummary> = {}
  for (const [label, values] of Object.entries(signalValues)) {
    result[label] = summarizeSignal(time, values)
  }
  return result
}
