/**
 * 示波器波形分析：游标插值、区间测量与窗口统计。
 * 所有函数均为纯函数，输入为当前显示的时间轴与各通道采样序列。
 */

export interface ChannelMeasurement {
  frequencyHz: number | null
  periodSeconds: number | null
  min: number | null
  max: number | null
  peakToPeak: number | null
  mean: number | null
  rms: number | null
}

export interface SelectionChannelValues {
  start: number | null
  end: number | null
  change: number | null
}

export interface SelectionResult {
  start: number
  end: number
  delta: number
  reciprocalHz: number | null
  channels: SelectionChannelValues[]
}

export interface CursorChannels {
  time: number
  yValue: number
  values: Array<number | null>
}

const EMPTY_MEASUREMENT: ChannelMeasurement = {
  frequencyHz: null,
  periodSeconds: null,
  min: null,
  max: null,
  peakToPeak: null,
  mean: null,
  rms: null,
}

/**
 * 在时间轴 t 处对采样序列做线性插值；越界或一侧为 NaN 时返回 null。
 */
export function interpolateSample(
  time: ArrayLike<number>,
  values: ArrayLike<number>,
  t: number,
): number | null {
  const length = Math.min(time.length, values.length)
  if (length === 0 || !Number.isFinite(t)) {
    return null
  }
  if (t < time[0] || t > time[length - 1]) {
    return null
  }

  let low = 0
  let high = length - 1
  while (low < high) {
    const middle = (low + high) >> 1
    if (time[middle] < t) {
      low = middle + 1
    } else {
      high = middle
    }
  }

  if (time[low] === t) {
    const exact = values[low]
    return Number.isFinite(exact) ? exact : null
  }
  if (low === 0) {
    return null
  }

  const t0 = time[low - 1]
  const t1 = time[low]
  const v0 = values[low - 1]
  const v1 = values[low]
  if (!Number.isFinite(v0) || !Number.isFinite(v1)) {
    return null
  }
  const span = t1 - t0
  if (span <= 0) {
    return v1
  }
  const ratio = (t - t0) / span
  return v0 + (v1 - v0) * ratio
}

/**
 * 基于中点阈值上升沿过零检测估计周期：
 * - 阈值取 (min + max) / 2，带 5% 峰峰值的迟滞，避免噪声在阈值附近重复触发；
 * - 相邻过零点之间线性插值到阈值精确时刻；
 * - 用首尾过零点跨度除以周期数，得到窗口内的平均周期。
 * 直流/恒定信号或不足一个完整周期时，频率/周期返回 null。
 */
export function measureChannel(
  time: ArrayLike<number>,
  values: ArrayLike<number>,
): ChannelMeasurement {
  const length = Math.min(time.length, values.length)
  if (length === 0) {
    return { ...EMPTY_MEASUREMENT }
  }

  let count = 0
  let min = Number.POSITIVE_INFINITY
  let max = Number.NEGATIVE_INFINITY
  let sum = 0
  let sumSquares = 0

  for (let index = 0; index < length; index += 1) {
    const value = values[index]
    if (!Number.isFinite(value)) {
      continue
    }
    count += 1
    if (value < min) min = value
    if (value > max) max = value
    sum += value
    sumSquares += value * value
  }

  if (count === 0) {
    return { ...EMPTY_MEASUREMENT }
  }

  const mean = sum / count
  const rms = Math.sqrt(Math.max(0, sumSquares / count))
  const range = max - min
  let frequencyHz: number | null = null
  let periodSeconds: number | null = null

  // 过滤数值舍入噪声导致的“伪波动”；极小但真实的信号仍可检测。
  const minimumRange = Math.max(
    Number.EPSILON * 64 * Math.max(Math.abs(min), Math.abs(max), 1),
    Number.MIN_VALUE,
  )

  if (count >= 4 && range > minimumRange) {
    const threshold = (min + max) / 2
    const hysteresis = range * 0.05
    const crossings: number[] = []
    let armed = false
    let previousTime = Number.NaN
    let previousValue = Number.NaN

    for (let index = 0; index < length; index += 1) {
      const value = values[index]
      if (!Number.isFinite(value)) {
        previousTime = Number.NaN
        previousValue = Number.NaN
        armed = false
        continue
      }
      const t = time[index]

      if (!armed && value <= threshold - hysteresis) {
        armed = true
      }
      if (
        armed &&
        Number.isFinite(previousValue) &&
        previousValue < threshold &&
        value >= threshold
      ) {
        const denominator = value - previousValue
        const ratio = denominator > 0 ? (threshold - previousValue) / denominator : 0
        crossings.push(previousTime + ratio * (t - previousTime))
        armed = false
      }

      previousTime = t
      previousValue = value
    }

    if (crossings.length >= 2) {
      const span = crossings[crossings.length - 1] - crossings[0]
      const period = span / (crossings.length - 1)
      if (Number.isFinite(period) && period > 0) {
        periodSeconds = period
        frequencyHz = 1 / period
      }
    }
  }

  return {
    frequencyHz,
    periodSeconds,
    min,
    max,
    peakToPeak: range,
    mean,
    rms,
  }
}

export function measureChannels(
  time: ArrayLike<number>,
  channels: Array<ArrayLike<number>>,
): ChannelMeasurement[] {
  return channels.map((channel) => measureChannel(time, channel))
}

/**
 * 游标区间 [a, b] 的时间差、时间倒数以及各通道首尾取值与变化量。
 */
export function computeSelection(
  time: ArrayLike<number>,
  channels: Array<ArrayLike<number>>,
  a: number,
  b: number,
): SelectionResult {
  const start = Math.min(a, b)
  const end = Math.max(a, b)
  const delta = end - start
  const reciprocalHz = delta > 0 && Number.isFinite(delta) ? 1 / delta : null
  const channelValues: SelectionChannelValues[] = channels.map((channel) => {
    const startValue = interpolateSample(time, channel, start)
    const endValue = interpolateSample(time, channel, end)
    const change = startValue != null && endValue != null ? endValue - startValue : null
    return { start: startValue, end: endValue, change }
  })
  return { start, end, delta, reciprocalHz, channels: channelValues }
}

/**
 * 鼠标位置读数：时间为横坐标对应值，yValue 为纵轴坐标对应值，
 * values 为各通道曲线在游标时间处的插值。
 */
export function readCursor(
  time: ArrayLike<number>,
  channels: Array<ArrayLike<number>>,
  cursorTime: number,
  yValue: number,
): CursorChannels {
  return {
    time: cursorTime,
    yValue,
    values: channels.map((channel) => interpolateSample(time, channel, cursorTime)),
  }
}
