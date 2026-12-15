import { describe, expect, it } from 'vitest'
import {
  analyzeHarmonics,
  computeSelection,
  findCrossings,
  findExtrema,
  findNearestSampleIndex,
  interpolateSample,
  measureChannel,
  measureChannels,
  readCursor,
  snapCursorTime,
} from '../../src/scope/scopeAnalysis'
import {
  EMPTY_READOUT,
  formatFrequency,
  formatFrequencyPrecise,
  formatSig,
  formatTime,
  formatTimePrecise,
  formatValue,
} from '../../src/scope/scopeFormat'

function sineSamples(
  frequency: number,
  amplitude: number,
  offset: number,
  duration: number,
  sampleRate: number,
): { time: Float64Array; values: Float64Array } {
  const count = Math.round(duration * sampleRate) + 1
  const time = new Float64Array(count)
  const values = new Float64Array(count)
  for (let index = 0; index < count; index += 1) {
    const t = index / sampleRate
    time[index] = t
    values[index] = offset + amplitude * Math.sin(2 * Math.PI * frequency * t)
  }
  return { time, values }
}

describe('示波器游标插值', () => {
  it('在线性区间内插值并处理边界、NaN 与越界', () => {
    const time = [0, 1, 2]
    const values = [0, 10, Number.NaN]
    expect(interpolateSample(time, values, 0.5)).toBeCloseTo(5)
    expect(interpolateSample(time, values, 1)).toBeCloseTo(10)
    expect(interpolateSample(time, values, 1.5)).toBeNull()
    expect(interpolateSample(time, values, 2)).toBeNull()
    expect(interpolateSample(time, values, -0.1)).toBeNull()
    expect(interpolateSample(time, values, 2.1)).toBeNull()
  })

  it('readCursor 返回横纵坐标与各通道插值', () => {
    const cursor = readCursor(
      [0, 2],
      [
        [0, 4],
        [10, 20],
      ],
      1,
      -3,
    )
    expect(cursor.time).toBe(1)
    expect(cursor.yValue).toBe(-3)
    expect(cursor.values[0]).toBeCloseTo(2)
    expect(cursor.values[1]).toBeCloseTo(15)
  })
})

describe('示波器窗口测量', () => {
  it('测量正弦波频率、周期、极值、均值与 RMS', () => {
    const { time, values } = sineSamples(50, 1, 2, 0.1, 20000)
    const measurement = measureChannel(time, values)
    expect(measurement.frequencyHz).toBeCloseTo(50, 2)
    expect(measurement.periodSeconds).toBeCloseTo(0.02, 4)
    expect(measurement.max).toBeCloseTo(3, 2)
    expect(measurement.min).toBeCloseTo(1, 2)
    expect(measurement.peakToPeak).toBeCloseTo(2, 2)
    expect(measurement.mean).toBeCloseTo(2, 2)
    expect(measurement.rms).toBeCloseTo(Math.sqrt(4 + 0.5), 2)
  })

  it('测量脉冲波频率并正确计算占空比相关的均值与 RMS', () => {
    const sampleRate = 100000
    const count = 1000
    const time = new Float64Array(count)
    const values = new Float64Array(count)
    for (let index = 0; index < count; index += 1) {
      time[index] = index / sampleRate
      values[index] = index % 100 < 30 ? 1 : 0
    }
    const measurement = measureChannel(time, values)
    expect(measurement.frequencyHz).toBeCloseTo(1000, 1)
    expect(measurement.periodSeconds).toBeCloseTo(0.001, 5)
    expect(measurement.max).toBe(1)
    expect(measurement.min).toBe(0)
    expect(measurement.mean).toBeCloseTo(0.3, 5)
    expect(measurement.rms).toBeCloseTo(Math.sqrt(0.3), 5)
  })

  it('直流或不足一个周期时不给出频率', () => {
    const constant = measureChannel([0, 0.1, 0.2], [5, 5, 5])
    expect(constant.frequencyHz).toBeNull()
    expect(constant.periodSeconds).toBeNull()
    expect(constant.min).toBe(5)
    expect(constant.max).toBe(5)
    expect(constant.peakToPeak).toBe(0)
    expect(constant.mean).toBe(5)
    expect(constant.rms).toBe(5)

    const short = sineSamples(50, 1, 0, 0.015, 20000)
    const partial = measureChannel(short.time, short.values)
    expect(partial.frequencyHz).toBeNull()
    expect(partial.periodSeconds).toBeNull()
    expect(partial.max).toBeCloseTo(1, 2)
    expect(partial.min).toBeCloseTo(-1, 2)
  })

  it('全部为 NaN 或空数据时返回空结果', () => {
    const empty = measureChannel([], [])
    expect(empty.frequencyHz).toBeNull()
    expect(empty.rms).toBeNull()
    const nan = measureChannel([0, 1], [Number.NaN, Number.NaN])
    expect(nan.max).toBeNull()
    expect(nan.mean).toBeNull()
  })

  it('measureChannels 按通道顺序返回结果', () => {
    const { time, values } = sineSamples(50, 1, 0, 0.06, 20000)
    const results = measureChannels(time, [values, Float64Array.from(values, () => 2)])
    expect(results).toHaveLength(2)
    expect(results[0].frequencyHz).toBeCloseTo(50, 2)
    expect(results[1].frequencyHz).toBeNull()
    expect(results[1].rms).toBe(2)
  })
})

describe('示波器游标区间测量', () => {
  it('计算时间差、时间倒数与各通道首尾变化', () => {
    const selection = computeSelection(
      [0, 1, 2],
      [
        [0, 10, 20],
        [1, 1, Number.NaN],
      ],
      1.5,
      0.5,
    )
    expect(selection.start).toBe(0.5)
    expect(selection.end).toBe(1.5)
    expect(selection.delta).toBe(1)
    expect(selection.reciprocalHz).toBe(1)
    expect(selection.channels[0].start).toBeCloseTo(5)
    expect(selection.channels[0].end).toBeCloseTo(15)
    expect(selection.channels[0].change).toBeCloseTo(10)
    expect(selection.channels[0].min).toBeCloseTo(5)
    expect(selection.channels[0].max).toBeCloseTo(15)
    expect(selection.channels[0].mean).toBeCloseTo(10)
    expect(selection.channels[0].rms).toBeCloseTo(Math.sqrt(350 / 3))
    expect(selection.channels[1].start).toBeCloseTo(1)
    expect(selection.channels[1].end).toBeNull()
    expect(selection.channels[1].change).toBeNull()
    expect(selection.channels[1].min).toBeCloseTo(1)
    expect(selection.channels[1].max).toBeCloseTo(1)
    expect(selection.channels[1].mean).toBeCloseTo(1)
  })

  it('零宽度区间的时间倒数为空', () => {
    const selection = computeSelection([0, 1], [[0, 1]], 0.3, 0.3)
    expect(selection.delta).toBe(0)
    expect(selection.reciprocalHz).toBeNull()
  })
})

describe('示波器吸附辅助', () => {
  it('查找最近采样点', () => {
    const time = [0, 1, 2, 3]
    expect(findNearestSampleIndex(time, -1)).toBe(0)
    expect(findNearestSampleIndex(time, 0.4)).toBe(0)
    expect(findNearestSampleIndex(time, 0.6)).toBe(1)
    expect(findNearestSampleIndex(time, 2.5)).toBe(2)
    expect(findNearestSampleIndex(time, 9)).toBe(3)
    expect(findNearestSampleIndex([], 0)).toBe(-1)
  })

  it('检测上升与下降穿越时刻', () => {
    const crossings = findCrossings([0, 1, 2, 3, 4], [-1, 1, -1, 1, -1])
    expect(crossings).toEqual([
      expect.closeTo(0.5),
      expect.closeTo(1.5),
      expect.closeTo(2.5),
      expect.closeTo(3.5),
    ])
    expect(findCrossings([0, 1, 2], [5, 5, 5])).toEqual([])
  })

  it('检测局部极值时刻', () => {
    expect(findExtrema([0, 1, 2, 3, 4], [0, 2, 1, -1, 0])).toEqual([1, 3])
    expect(findExtrema([0, 1, 2, 3], [0, 1, 2, 3])).toEqual([])
  })

  it('按模式吸附游标时间并保留最近样本序号', () => {
    const time = [0, 1, 2, 3, 4]
    const values = [-1, 1, -1, 1, -1]
    expect(snapCursorTime(time, values, 0.6, 'off')).toEqual({ time: 0.6, sampleIndex: 1 })
    expect(snapCursorTime(time, values, 0.6, 'sample')).toEqual({ time: 1, sampleIndex: 1 })
    expect(snapCursorTime(time, values, 0.2, 'zero')).toEqual({ time: 0.5, sampleIndex: 0 })
    expect(snapCursorTime(time, values, 2.1, 'extrema')).toEqual({ time: 2, sampleIndex: 2 })
    expect(snapCursorTime([0, 1, 2], [1, 1, 1], 0.7, 'zero')).toEqual({ time: 0.7, sampleIndex: 1 })
  })
})

describe('示波器谐波分析与 THD', () => {
  it('纯正弦波的基波幅值、有效值与 THD', () => {
    const { time, values } = sineSamples(50, 1, 0, 0.1, 20000)
    const harmonic = analyzeHarmonics(time, values, 50, 10)
    expect(harmonic).not.toBeNull()
    expect(harmonic!.fundamentalHz).toBe(50)
    expect(harmonic!.fundamentalAmplitude).toBeCloseTo(1, 2)
    expect(harmonic!.fundamentalRms).toBeCloseTo(Math.SQRT1_2, 2)
    expect(harmonic!.components[0].phaseDeg).toBeCloseTo(-90, 0)
    expect(harmonic!.thdPercent).not.toBeNull()
    expect(harmonic!.thdPercent!).toBeLessThan(0.05)
    expect(harmonic!.components[0].relativePercent).toBeCloseTo(100, 4)
    expect(harmonic!.components.some((component) => component.order === 3)).toBe(true)
  })

  it('叠加三次谐波时 THD 反映相对幅值', () => {
    const sampleRate = 20000
    const count = 2001
    const time = new Float64Array(count)
    const values = new Float64Array(count)
    for (let index = 0; index < count; index += 1) {
      const t = index / sampleRate
      time[index] = t
      values[index] = Math.sin(2 * Math.PI * 50 * t) + 0.5 * Math.sin(2 * Math.PI * 150 * t)
    }
    const harmonic = analyzeHarmonics(time, values, 50, 10)
    expect(harmonic).not.toBeNull()
    expect(harmonic!.components[0].amplitude).toBeCloseTo(1, 2)
    const third = harmonic!.components.find((component) => component.order === 3)
    expect(third).toBeDefined()
    expect(third!.amplitude).toBeCloseTo(0.5, 2)
    expect(third!.relativePercent).toBeCloseTo(50, 0)
    expect(harmonic!.thdPercent).toBeCloseTo(50, 0)

    const shiftedTime = new Float64Array(count)
    const shiftedValues = new Float64Array(count)
    const phase = (30 * Math.PI) / 180
    for (let index = 0; index < count; index += 1) {
      const t = index / sampleRate
      shiftedTime[index] = t
      shiftedValues[index] = Math.cos(2 * Math.PI * 50 * t + phase)
    }
    const shifted = analyzeHarmonics(shiftedTime, shiftedValues, 50, 3)
    expect(shifted!.components[0].phaseDeg).toBeCloseTo(30, 1)
  })

  it('直流、非法基波频率或超出 Nyquist 时返回空分析', () => {
    expect(analyzeHarmonics([0, 1, 2, 3], [5, 5, 5, 5], 0.1)).not.toBeNull()
    const direct = analyzeHarmonics([0, 1, 2, 3], [5, 5, 5, 5], 0.1)
    expect(direct!.thdPercent).toBeNull()
    expect(analyzeHarmonics([0, 1, 2, 3], [1, 2, 3, 4], 0)).toBeNull()
    expect(analyzeHarmonics([0, 1, 2, 3], [1, 2, 3, 4], -10)).toBeNull()
    expect(analyzeHarmonics([0, 0.001, 0.002, 0.003], [1, 2, 3, 4], 600)).toBeNull()
    expect(analyzeHarmonics([0, 1], [1, 2], 50)).toBeNull()
  })

  it('只统计 Nyquist 频率以内的谐波阶次', () => {
    const sampleRate = 1000
    const count = 201
    const time = new Float64Array(count)
    const values = new Float64Array(count)
    for (let index = 0; index < count; index += 1) {
      time[index] = index / sampleRate
      values[index] = Math.sin(2 * Math.PI * 100 * time[index])
    }
    const harmonic = analyzeHarmonics(time, values, 100, 20)
    expect(harmonic).not.toBeNull()
    const maxFrequency = Math.max(...harmonic!.components.map((component) => component.frequencyHz))
    expect(maxFrequency).toBeLessThan(sampleRate / 2)
    expect(harmonic!.components.length).toBeLessThanOrEqual(4)
  })
})

describe('示波器读数格式化', () => {
  it('时间按 ns/µs/ms/s 自适应单位显示', () => {
    expect(formatTime(0.0000005)).toBe('500 ns')
    expect(formatTime(0.00005)).toBe('50 µs')
    expect(formatTime(0.002)).toBe('2 ms')
    expect(formatTime(2)).toBe('2 s')
    expect(formatTime(null)).toBe(EMPTY_READOUT)
    expect(formatTime(Number.NaN)).toBe(EMPTY_READOUT)
  })

  it('频率按 Hz/kHz/MHz 显示，数值保留有效数字', () => {
    expect(formatFrequency(50)).toBe('50 Hz')
    expect(formatFrequency(20000)).toBe('20 kHz')
    expect(formatFrequency(2500000)).toBe('2.5 MHz')
    expect(formatFrequency(null)).toBe(EMPTY_READOUT)
    expect(formatSig(0.70710678, 5)).toBe('0.70711')
    expect(formatSig(-0)).toBe('0')
    expect(formatValue(1200000)).toBe('1.2e6')
  })

  it('测量弹窗使用更高精度的频率与周期格式', () => {
    expect(formatFrequencyPrecise(50)).toBe('50.000000 Hz')
    expect(formatFrequencyPrecise(20000)).toBe('20.000000 kHz')
    expect(formatFrequencyPrecise(2500000)).toBe('2.500000 MHz')
    expect(formatFrequencyPrecise(null)).toBe(EMPTY_READOUT)
    expect(formatTimePrecise(0.02)).toBe('20.000000 ms')
    expect(formatTimePrecise(0.00005)).toBe('50.000000 µs')
    expect(formatTimePrecise(2)).toBe('2.000000 s')
    expect(formatTimePrecise(null)).toBe(EMPTY_READOUT)
  })
})
