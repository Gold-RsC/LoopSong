import { describe, expect, it } from 'vitest'
import {
  computeSelection,
  interpolateSample,
  measureChannel,
  measureChannels,
  readCursor,
} from '../../src/scope/scopeAnalysis'
import {
  EMPTY_READOUT,
  formatFrequency,
  formatSig,
  formatTime,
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
    expect(selection.channels[1].start).toBeCloseTo(1)
    expect(selection.channels[1].end).toBeNull()
    expect(selection.channels[1].change).toBeNull()
  })

  it('零宽度区间的时间倒数为空', () => {
    const selection = computeSelection([0, 1], [[0, 1]], 0.3, 0.3)
    expect(selection.delta).toBe(0)
    expect(selection.reciprocalHz).toBeNull()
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
})
