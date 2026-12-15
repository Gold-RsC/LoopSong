import { describe, expect, it } from 'vitest'
import { computeSelection, measureChannel } from '../../src/scope/scopeAnalysis'
import {
  buildScopeCsv,
  formatHoverSummary,
  formatMeasurementSummary,
  formatSelectionSummary,
} from '../../src/scope/scopeExport'

const series = [
  { key: 'ch1', label: '参考正弦' },
  { key: 'ch2', label: '输出' },
]

describe('示波器导出与读数摘要', () => {
  it('导出完整窗口 CSV', () => {
    const csv = buildScopeCsv(
      [0, 1, 2],
      [
        [0, 10, 20],
        [1, 2, 3],
      ],
      ['ch1', 'ch2'],
    )
    const lines = csv.trim().split('\n')
    expect(lines).toHaveLength(4)
    expect(lines[0]).toBe('time,ch1,ch2')
    expect(lines[1]).toBe('0.0000000,0.00000000,1.00000000')
    expect(lines[3]).toBe('2.0000000,20.0000000,3.00000000')
  })

  it('导出区间 CSV 时包含边界插值行与区间内采样点', () => {
    const csv = buildScopeCsv(
      [0, 1, 2],
      [
        [0, 10, 20],
        [1, 2, 3],
      ],
      ['ch1'],
      0.5,
      1.5,
    )
    const lines = csv.trim().split('\n')
    expect(lines).toHaveLength(4)
    expect(lines[0]).toBe('time,ch1')
    const rows = lines.slice(1).map((line) => line.split(',').map(Number))
    expect(rows[0][0]).toBeCloseTo(0.5, 7)
    expect(rows[0][1]).toBeCloseTo(5, 7)
    expect(rows[1][0]).toBeCloseTo(1, 7)
    expect(rows[1][1]).toBeCloseTo(10, 7)
    expect(rows[2][0]).toBeCloseTo(1.5, 7)
    expect(rows[2][1]).toBeCloseTo(15, 7)
  })

  it('区间完全超出数据范围时只保留表头，空数据同样处理', () => {
    expect(buildScopeCsv([0, 1], [[0, 1]], ['ch1'], 5, 6)).toBe('time,ch1\n')
    expect(buildScopeCsv([], [], ['ch1'])).toBe('time,ch1\n')
  })

  it('格式化区间、游标与窗口测量摘要', () => {
    const selection = computeSelection([0, 1, 2], [[0, 10, 20]], 0.5, 1.5)
    const selectionText = formatSelectionSummary(selection, series)
    expect(selectionText).toContain('Δt 1 s')
    expect(selectionText).toContain('1/Δt 1 Hz')
    expect(selectionText).toContain('最大 15')
    expect(selectionText).toContain('平均 10')
    expect(selectionText).toContain('RMS 10.801')

    const hoverText = formatHoverSummary(
      { time: 0.5, yValue: 3, values: [5], sampleIndex: 12, tick: 240 },
      series,
    )
    expect(hoverText).toContain('t 500 ms')
    expect(hoverText).toContain('样本 #12 · tick 240')
    expect(hoverText).toContain('参考正弦: 5')

    const measurement = measureChannel(
      Array.from({ length: 2001 }, (_, index) => index / 20000),
      Array.from({ length: 2001 }, (_, index) => Math.sin(2 * Math.PI * 50 * (index / 20000))),
    )
    const measureText = formatMeasurementSummary([measurement], series)
    expect(measureText).toContain('频率 50.0000')
    expect(measureText).toContain('Hz')
    expect(measureText).toContain('周期 20.0000')
    expect(measureText).toContain('ms')
  })
})
