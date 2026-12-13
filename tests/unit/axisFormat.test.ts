import { describe, expect, it } from 'vitest'
import { formatAxisTick } from '../../src/scope/axisFormat'

describe('示波器纵轴刻度格式化', () => {
  it('按刻度间距保留足够小数位', () => {
    expect(formatAxisTick(45.4, 0.2)).toBe('45.4')
    expect(formatAxisTick(45.44, 0.02)).toBe('45.44')
    expect(formatAxisTick(45.446, 0.002)).toBe('45.446')
    expect(formatAxisTick(45.446, 0.0002)).toBe('45.446')
    expect(formatAxisTick(-0.5, 0.1)).toBe('-0.5')
  })

  it('去掉多余的尾零并处理 0 与大数', () => {
    expect(formatAxisTick(0, 0.001)).toBe('0')
    expect(formatAxisTick(45, 0.001)).toBe('45')
    expect(formatAxisTick(1_234_567, 1000)).toContain('e+')
    expect(formatAxisTick(Number.NaN, 0.1)).toBe('')
  })
})
