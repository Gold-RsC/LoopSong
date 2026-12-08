import { describe, expect, it } from 'vitest'
import { ScopeBuffer } from '../../src/engine/scopeBuffer'

describe('示波器环形缓冲', () => {
  it('溢出后保留最新数据并按时间顺序导出', () => {
    const buffer = new ScopeBuffer(100, ['ch1', 'ch2'], [true, false])
    for (let index = 0; index < 150; index += 1) {
      buffer.sample(index * 0.001, Float64Array.from([index, -index]))
    }

    const csv = buffer.toCsv()
    const lines = csv.trim().split(/\r?\n/)
    expect(lines[0]).toBe('time,ch1')
    expect(lines).toHaveLength(101)
    expect(Number(lines[1].split(',')[0])).toBeCloseTo(0.05)
    expect(Number(lines[1].split(',')[1])).toBeCloseTo(50)
    expect(Number(lines[100].split(',')[0])).toBeCloseTo(0.149)
    expect(Number(lines[100].split(',')[1])).toBeCloseTo(149)
  })

  it('getFrame 只返回已连接通道并限制时间窗', () => {
    const buffer = new ScopeBuffer(1000, ['ch1', 'ch2'], [true, false])
    for (let index = 0; index < 200; index += 1) {
      buffer.sample(index * 0.00005, Float64Array.from([index, -index]))
    }

    const frame = buffer.getFrame('scope', 0.001, 500)
    expect(frame.channels).toHaveLength(1)
    expect(frame.channels[0].portId).toBe('ch1')
    expect(frame.time.length).toBeGreaterThan(0)
    expect(frame.time[frame.time.length - 1]).toBeCloseTo(199 * 0.00005)
    for (const value of frame.channels[0].data) {
      expect(value).toBeGreaterThanOrEqual(179)
    }
  })

  it('reset 清空缓冲', () => {
    const buffer = new ScopeBuffer(100, ['ch1'], [true])
    buffer.sample(0.001, Float64Array.from([1]))
    expect(buffer.toCsv().trim().split(/\r?\n/)).toHaveLength(2)
    buffer.reset()
    expect(buffer.toCsv().trim().split(/\r?\n/)).toHaveLength(1)
  })
})
