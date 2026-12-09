import { describe, expect, it } from 'vitest'
import { compileProject } from '../../src/engine/compile'
import type { Simulation } from '../../src/engine/simulation'
import type { ScopeFrame } from '../../src/engine/types'
import { exampleProjects } from '../../src/examples/library'

const TICKS_2S = 40000

function firstScope(simulation: Simulation): ScopeFrame {
  const frames = simulation.getScopeFrames()
  expect(frames).toHaveLength(1)
  return frames[0]
}

function channelData(frame: ScopeFrame, portId: string): Float32Array {
  const channel = frame.channels.find((entry) => entry.portId === portId)
  expect(channel).toBeDefined()
  return channel?.data ?? new Float32Array(0)
}

function rms(data: Float32Array): number {
  let sum = 0
  for (const value of data) {
    sum += value * value
  }
  return Math.sqrt(sum / Math.max(1, data.length))
}

function lastValue(frame: ScopeFrame, portId: string): number {
  const data = channelData(frame, portId)
  return data[data.length - 1] ?? Number.NaN
}

const checks: Record<string, (frame: ScopeFrame) => void> = {
  vcm: (frame) => {
    const ucRms = rms(channelData(frame, 'ch2'))
    expect(ucRms).toBeGreaterThan(20)
    expect(ucRms).toBeLessThan(28)
  },
  'buck-voltage': (frame) => {
    expect(lastValue(frame, 'ch2')).toBeCloseTo(12, 1)
  },
  'buck-current': (frame) => {
    expect(lastValue(frame, 'ch2')).toBeCloseTo(2, 1)
  },
  'motor-speed': (frame) => {
    expect(lastValue(frame, 'ch2')).toBeCloseTo(100, 0)
  },
  temperature: (frame) => {
    const value = lastValue(frame, 'ch2')
    expect(value).toBeGreaterThan(55)
    expect(value).toBeLessThan(65)
  },
  'second-order': (frame) => {
    expect(lastValue(frame, 'ch2')).toBeCloseTo(1, 2)
  },
  'grid-current': (frame) => {
    const currentRms = rms(channelData(frame, 'ch2'))
    expect(currentRms).toBeGreaterThan(1.8)
    expect(currentRms).toBeLessThan(2.1)
  },
  'buck-cascade': (frame) => {
    expect(lastValue(frame, 'ch2')).toBeCloseTo(12, 1)
    expect(lastValue(frame, 'ch4')).toBeCloseTo(6, 1)
  },
  'motor-cascade': (frame) => {
    expect(lastValue(frame, 'ch2')).toBeCloseTo(100, 0)
    const current = lastValue(frame, 'ch4')
    expect(current).toBeGreaterThan(0)
    expect(current).toBeLessThan(0.5)
  },
  'motor-position': (frame) => {
    expect(lastValue(frame, 'ch2')).toBeCloseTo(1, 2)
  },
  'signal-filter': (frame) => {
    const filteredRms = rms(channelData(frame, 'ch3'))
    const noisyRms = rms(channelData(frame, 'ch2'))
    expect(filteredRms).toBeLessThan(noisyRms)
    expect(filteredRms).toBeGreaterThan(0.5)
  },
}

describe('示例库', () => {
  it.each(exampleProjects)('$name 可编译并稳定运行 2 s', (example) => {
    const { simulation, issues } = compileProject(example.create())
    expect(issues.filter((issue) => issue.severity === 'error')).toEqual([])
    expect(simulation).not.toBeNull()
    if (!simulation) {
      return
    }

    expect(() => simulation.advance(TICKS_2S)).not.toThrow()

    for (const block of simulation.blocks) {
      for (const value of block.outputValues) {
        expect(Number.isFinite(value)).toBe(true)
        expect(Math.abs(value)).toBeLessThan(1e6)
      }
    }

    const frame = firstScope(simulation)
    expect(frame.channels.length).toBeGreaterThanOrEqual(2)
    for (const channel of frame.channels) {
      expect(channel.data.length).toBeGreaterThan(0)
      for (const value of channel.data) {
        expect(Number.isFinite(value)).toBe(true)
        expect(Math.abs(value)).toBeLessThan(1e6)
      }
    }

    checks[example.id]?.(frame)
  })
})
