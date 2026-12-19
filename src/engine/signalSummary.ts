import { measureChannel, type ChannelMeasurement } from '../scope/scopeAnalysis'

export interface SignalSummary extends ChannelMeasurement {
  /** 参与统计的有限采样点数。 */
  sampleCount: number
  first: number | null
  last: number | null
  change: number | null
}

/**
 * 对一段采样序列做结构化测量：复用示波器的 min/max/mean/rms 与频率估计，
 * 并补充首值、末值与变化量。无有限采样时各数值字段为 null。
 */
export function summarizeSignal(time: ArrayLike<number>, values: ArrayLike<number>): SignalSummary {
  const length = Math.min(time.length, values.length)
  let sampleCount = 0
  let first: number | null = null
  let last: number | null = null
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
  }
  const measurement = measureChannel(time, values)
  return {
    ...measurement,
    sampleCount,
    first,
    last,
    change: first !== null && last !== null ? last - first : null,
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
