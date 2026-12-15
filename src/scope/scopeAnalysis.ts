/**
 * 示波器波形分析：游标插值、吸附、区间测量、窗口统计与谐波分析。
 * 所有函数均为纯函数，输入为当前显示的时间轴与各通道采样序列。
 */

export type SnapMode = 'off' | 'sample' | 'zero' | 'extrema'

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
  min: number | null
  max: number | null
  mean: number | null
  rms: number | null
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

export interface SnapResult {
  time: number
  sampleIndex: number
}

export interface HarmonicComponent {
  order: number
  frequencyHz: number
  amplitude: number
  /** 相对窗口起点的相位角（度），范围 -180..180 */
  phaseDeg: number
  relativePercent: number | null
}

export interface HarmonicAnalysis {
  fundamentalHz: number
  fundamentalAmplitude: number
  fundamentalRms: number
  thdPercent: number | null
  components: HarmonicComponent[]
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

function minimumSignalRange(min: number, max: number): number {
  return Math.max(Number.EPSILON * 64 * Math.max(Math.abs(min), Math.abs(max), 1), Number.MIN_VALUE)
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

  if (count >= 4 && range > minimumSignalRange(min, max)) {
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

function intervalStatistics(
  time: ArrayLike<number>,
  values: ArrayLike<number>,
  start: number,
  end: number,
): { min: number; max: number; mean: number; rms: number } | null {
  const samples: number[] = []
  const startValue = interpolateSample(time, values, start)
  if (startValue != null) {
    samples.push(startValue)
  }
  if (end !== start) {
    const endValue = interpolateSample(time, values, end)
    if (endValue != null) {
      samples.push(endValue)
    }
  }
  const length = Math.min(time.length, values.length)
  for (let index = 0; index < length; index += 1) {
    const t = time[index]
    if (t > start && t < end) {
      const value = values[index]
      if (Number.isFinite(value)) {
        samples.push(value)
      }
    }
  }
  if (samples.length === 0) {
    return null
  }
  let min = Number.POSITIVE_INFINITY
  let max = Number.NEGATIVE_INFINITY
  let sum = 0
  let sumSquares = 0
  for (const value of samples) {
    if (value < min) min = value
    if (value > max) max = value
    sum += value
    sumSquares += value * value
  }
  return {
    min,
    max,
    mean: sum / samples.length,
    rms: Math.sqrt(Math.max(0, sumSquares / samples.length)),
  }
}

/**
 * 游标区间 [a, b] 的时间差、时间倒数以及各通道首尾取值、变化量和区间统计。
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
    const stats = intervalStatistics(time, channel, start, end)
    return {
      start: startValue,
      end: endValue,
      change,
      min: stats?.min ?? null,
      max: stats?.max ?? null,
      mean: stats?.mean ?? null,
      rms: stats?.rms ?? null,
    }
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

export function findNearestSampleIndex(time: ArrayLike<number>, t: number): number {
  const length = time.length
  if (length === 0) {
    return -1
  }
  if (!Number.isFinite(t) || t <= time[0]) {
    return 0
  }
  if (t >= time[length - 1]) {
    return length - 1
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
  if (low === 0) {
    return 0
  }
  return t - time[low - 1] <= time[low] - t ? low - 1 : low
}

/**
 * 找到信号在中点阈值处的所有穿越时刻（上升沿与下降沿，带迟滞）。
 */
export function findCrossings(time: ArrayLike<number>, values: ArrayLike<number>): number[] {
  const length = Math.min(time.length, values.length)
  if (length < 2) {
    return []
  }
  let count = 0
  let min = Number.POSITIVE_INFINITY
  let max = Number.NEGATIVE_INFINITY
  for (let index = 0; index < length; index += 1) {
    const value = values[index]
    if (!Number.isFinite(value)) continue
    count += 1
    if (value < min) min = value
    if (value > max) max = value
  }
  const range = max - min
  if (count < 2 || range <= minimumSignalRange(min, max)) {
    return []
  }

  const threshold = (min + max) / 2
  const hysteresis = range * 0.05
  const crossings: number[] = []
  let riseArmed = false
  let fallArmed = false
  let previousTime = Number.NaN
  let previousValue = Number.NaN

  for (let index = 0; index < length; index += 1) {
    const value = values[index]
    if (!Number.isFinite(value)) {
      previousTime = Number.NaN
      previousValue = Number.NaN
      riseArmed = false
      fallArmed = false
      continue
    }
    const t = time[index]
    if (!riseArmed && value <= threshold - hysteresis) {
      riseArmed = true
    }
    if (!fallArmed && value >= threshold + hysteresis) {
      fallArmed = true
    }
    if (Number.isFinite(previousValue) && Number.isFinite(previousTime)) {
      const denominator = value - previousValue
      if (riseArmed && previousValue < threshold && value >= threshold) {
        const ratio = denominator > 0 ? (threshold - previousValue) / denominator : 0
        crossings.push(previousTime + ratio * (t - previousTime))
        riseArmed = false
      } else if (fallArmed && previousValue > threshold && value <= threshold) {
        const ratio = denominator < 0 ? (threshold - previousValue) / denominator : 0
        crossings.push(previousTime + ratio * (t - previousTime))
        fallArmed = false
      }
    }
    previousTime = t
    previousValue = value
  }
  crossings.sort((left, right) => left - right)
  return crossings
}

/**
 * 找到信号的局部极大 / 极小值时刻。
 */
export function findExtrema(time: ArrayLike<number>, values: ArrayLike<number>): number[] {
  const length = Math.min(time.length, values.length)
  if (length < 3) {
    return []
  }
  const extrema: number[] = []
  for (let index = 1; index < length - 1; index += 1) {
    const previous = values[index - 1]
    const current = values[index]
    const next = values[index + 1]
    if (!Number.isFinite(previous) || !Number.isFinite(current) || !Number.isFinite(next)) {
      continue
    }
    const isPeak = current > previous && current >= next
    const isTrough = current < previous && current <= next
    if (isPeak || isTrough) {
      extrema.push(time[index])
    }
  }
  return extrema
}

export function getSnapCandidates(
  time: ArrayLike<number>,
  values: ArrayLike<number>,
  mode: SnapMode,
): number[] {
  if (mode === 'sample') {
    return Array.from(time)
  }
  if (mode === 'zero') {
    return findCrossings(time, values)
  }
  if (mode === 'extrema') {
    return findExtrema(time, values)
  }
  return []
}

export function snapCursorTime(
  time: ArrayLike<number>,
  values: ArrayLike<number>,
  targetTime: number,
  mode: SnapMode,
  candidates?: readonly number[],
): SnapResult {
  const sampleIndex = findNearestSampleIndex(time, targetTime)
  if (mode === 'off' || sampleIndex < 0) {
    return { time: targetTime, sampleIndex }
  }
  if (mode === 'sample') {
    const sampleTime = time[sampleIndex]
    return {
      time: Number.isFinite(sampleTime) ? sampleTime : targetTime,
      sampleIndex,
    }
  }
  const list = candidates ?? getSnapCandidates(time, values, mode)
  if (list.length === 0) {
    return { time: targetTime, sampleIndex }
  }
  let best = list[0]
  let bestDistance = Math.abs(best - targetTime)
  for (let index = 1; index < list.length; index += 1) {
    const distance = Math.abs(list[index] - targetTime)
    if (distance < bestDistance) {
      best = list[index]
      bestDistance = distance
    }
  }
  return { time: best, sampleIndex: findNearestSampleIndex(time, best) }
}

/**
 * 基于当前窗口数据与指定基波频率做 Hann 窗离散傅里叶分析，计算各次谐波与 THD。
 * THD 定义为除基波外前 maxOrder 次谐波幅值平方和开根号 / 基波幅值。
 * 高于 Nyquist 频率的谐波不做计算。
 */
export function analyzeHarmonics(
  time: ArrayLike<number>,
  values: ArrayLike<number>,
  fundamentalHz: number,
  maxOrder = 20,
): HarmonicAnalysis | null {
  const length = Math.min(time.length, values.length)
  if (length < 4 || !Number.isFinite(fundamentalHz) || fundamentalHz <= 0) {
    return null
  }

  const sampleTimes: number[] = []
  const sampleValues: number[] = []
  let sum = 0
  for (let index = 0; index < length; index += 1) {
    const t = time[index]
    const value = values[index]
    if (!Number.isFinite(t) || !Number.isFinite(value)) continue
    sampleTimes.push(t)
    sampleValues.push(value)
    sum += value
  }
  const count = sampleValues.length
  if (count < 4) {
    return null
  }
  const duration = sampleTimes[count - 1] - sampleTimes[0]
  if (!(duration > 0)) {
    return null
  }
  const sampleRate = (count - 1) / duration
  const nyquist = sampleRate / 2
  if (fundamentalHz >= nyquist) {
    return null
  }

  const mean = sum / count
  let maxAc = 0
  const windowed: number[] = new Array(count)
  let windowSum = 0
  for (let index = 0; index < count; index += 1) {
    const phase = (2 * Math.PI * index) / (count - 1)
    const windowValue = 0.5 - 0.5 * Math.cos(phase)
    const ac = sampleValues[index] - mean
    windowed[index] = ac * windowValue
    windowSum += windowValue
    const magnitude = Math.abs(ac)
    if (magnitude > maxAc) maxAc = magnitude
  }
  if (windowSum <= 0) {
    return null
  }

  const orders = Math.max(1, Math.min(Math.floor(maxOrder), 64))
  const originTime = sampleTimes[0]
  const components: HarmonicComponent[] = []
  for (let order = 1; order <= orders; order += 1) {
    const frequencyHz = order * fundamentalHz
    if (frequencyHz >= nyquist) {
      break
    }
    let real = 0
    let imaginary = 0
    for (let index = 0; index < count; index += 1) {
      const angle = 2 * Math.PI * frequencyHz * (sampleTimes[index] - originTime)
      const sample = windowed[index]
      real += sample * Math.cos(angle)
      imaginary -= sample * Math.sin(angle)
    }
    const amplitude = (2 * Math.hypot(real, imaginary)) / windowSum
    const phaseDeg = (Math.atan2(imaginary, real) * 180) / Math.PI
    components.push({
      order,
      frequencyHz,
      amplitude,
      phaseDeg,
      relativePercent: null,
    })
  }
  if (components.length === 0) {
    return null
  }

  const fundamentalAmplitude = components[0].amplitude
  const fundamentalValid =
    fundamentalAmplitude > 0 &&
    Number.isFinite(fundamentalAmplitude) &&
    fundamentalAmplitude > maxAc * 1e-9
  for (const component of components) {
    component.relativePercent = fundamentalValid
      ? (component.amplitude / fundamentalAmplitude) * 100
      : null
  }

  let thdPercent: number | null = null
  if (fundamentalValid) {
    let harmonicsSquares = 0
    for (let index = 1; index < components.length; index += 1) {
      const amplitude = components[index].amplitude
      harmonicsSquares += amplitude * amplitude
    }
    thdPercent = (Math.sqrt(harmonicsSquares) / fundamentalAmplitude) * 100
  }

  return {
    fundamentalHz,
    fundamentalAmplitude,
    fundamentalRms: fundamentalAmplitude / Math.SQRT2,
    thdPercent,
    components,
  }
}
