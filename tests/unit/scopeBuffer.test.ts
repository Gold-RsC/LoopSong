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

    const frame = buffer.getFrame('scope', 0.001, 20000, 500, {
      mode: 'free',
      edge: 'rising',
      level: 0,
      portId: 'ch1',
    })
    expect(frame.channels).toHaveLength(1)
    expect(frame.channels[0].portId).toBe('ch1')
    expect(frame.time.length).toBeGreaterThan(0)
    expect(frame.time[frame.time.length - 1]).toBeCloseTo(199 * 0.00005)
    for (const value of frame.channels[0].data) {
      expect(value).toBeGreaterThanOrEqual(179)
    }
  })

  it('触发模式把触发点固定在窗口同一位置', () => {
    const buffer = new ScopeBuffer(4000, ['ch1'], [true])
    for (let index = 0; index < 2000; index += 1) {
      const time = index / 20000
      buffer.sample(time, Float64Array.from([Math.sin(2 * Math.PI * 50 * time)]))
    }

    const frame = buffer.getFrame('scope', 0.02, 20000, 1200, {
      mode: 'auto',
      edge: 'rising',
      level: 0,
      portId: 'ch1',
    })
    expect(frame.triggered).toBe(true)
    expect(frame.time.length).toBe(400)
    const triggerIndex = Math.floor(400 * 0.3)
    expect(frame.channels[0].data[triggerIndex - 1]).toBeLessThan(0)
    expect(frame.channels[0].data[triggerIndex]).toBeGreaterThanOrEqual(0)

    for (let index = 0; index < 200; index += 1) {
      const time = (2000 + index) / 20000
      buffer.sample(time, Float64Array.from([Math.sin(2 * Math.PI * 50 * time)]))
    }
    const next = buffer.getFrame('scope', 0.02, 20000, 1200, {
      mode: 'auto',
      edge: 'rising',
      level: 0,
      portId: 'ch1',
    })
    expect(next.triggered).toBe(true)
    expect(next.channels[0].data[triggerIndex - 1]).toBeLessThan(0)
    expect(next.channels[0].data[triggerIndex]).toBeGreaterThanOrEqual(0)
  })

  it('Normal 模式无触发时返回空帧', () => {
    const buffer = new ScopeBuffer(4000, ['ch1'], [true])
    for (let index = 0; index < 1000; index += 1) {
      const time = index / 20000
      buffer.sample(time, Float64Array.from([Math.sin(2 * Math.PI * 50 * time)]))
    }
    const frame = buffer.getFrame('scope', 0.02, 20000, 1200, {
      mode: 'normal',
      edge: 'rising',
      level: 2,
      portId: 'ch1',
    })
    expect(frame.triggered).toBe(false)
    expect(frame.time.length).toBe(0)
  })

  it('预触发比例决定触发点在窗口中的位置', () => {
    const buffer = new ScopeBuffer(400, ['ch1'], [true])
    for (let index = 0; index < 200; index += 1) {
      const pulse = index > 0 && index % 20 === 0 ? 1 : -1
      buffer.sample(index / 1000, Float64Array.from([pulse]))
    }

    const early = buffer.getFrame('scope', 0.1, 1000, 1200, {
      mode: 'auto',
      edge: 'rising',
      level: 0,
      portId: 'ch1',
      preFraction: 0.3,
    })
    expect(early.triggered).toBe(true)
    expect(early.time[30]).toBeCloseTo(0.12, 6)
    expect(early.channels[0].data[30]).toBeGreaterThan(0)
    expect(early.channels[0].data[29]).toBeLessThan(0)

    const late = buffer.getFrame('scope', 0.1, 1000, 1200, {
      mode: 'auto',
      edge: 'rising',
      level: 0,
      portId: 'ch1',
      preFraction: 0.5,
    })
    expect(late.triggered).toBe(true)
    expect(late.time[50]).toBeCloseTo(0.14, 6)
    expect(late.channels[0].data[50]).toBeGreaterThan(0)
    expect(late.channels[0].data[49]).toBeLessThan(0)
  })

  it('Holdoff 忽略间隔内的触发边沿', () => {
    const buffer = new ScopeBuffer(400, ['ch1'], [true])
    for (let index = 0; index < 200; index += 1) {
      const pulse = index > 0 && index % 5 === 0 ? 1 : -1
      buffer.sample(index / 1000, Float64Array.from([pulse]))
    }
    const base = { mode: 'auto' as const, edge: 'rising' as const, level: 0, portId: 'ch1' }

    const noHoldoff = buffer.getFrame('scope', 0.1, 1000, 1200, base)
    expect(noHoldoff.triggered).toBe(true)
    expect(noHoldoff.time[30]).toBeCloseTo(0.13, 6)

    const held = buffer.getFrame('scope', 0.1, 1000, 1200, {
      ...base,
      holdoffSeconds: 0.03,
    })
    expect(held.triggered).toBe(true)
    expect(held.time[30]).toBeCloseTo(0.125, 6)
    expect(held.channels[0].data[30]).toBeGreaterThan(0)
    // 再切回无 Holdoff 时重新按完整历史计算
    const restored = buffer.getFrame('scope', 0.1, 1000, 1200, base)
    expect(restored.time[30]).toBeCloseTo(0.13, 6)
  })

  it('reset 清空缓冲', () => {
    const buffer = new ScopeBuffer(100, ['ch1'], [true])
    buffer.sample(0.001, Float64Array.from([1]))
    expect(buffer.toCsv().trim().split(/\r?\n/)).toHaveLength(2)
    buffer.reset()
    expect(buffer.toCsv().trim().split(/\r?\n/)).toHaveLength(1)
  })
})
