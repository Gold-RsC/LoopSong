import { describe, expect, it } from 'vitest'
import { compileProject } from '../../src/engine/compile'
import type { Simulation } from '../../src/engine/simulation'
import type { ScopeFrame } from '../../src/engine/types'
import { exampleProjects } from '../../src/examples/library'

const TICKS_2S = 40000

function blockOutput(simulation: Simulation, id: string, index = 0): number {
  const block = simulation.blocks.find((entry) => entry.id === id)
  expect(block).toBeDefined()
  return block?.outputValues[index] ?? Number.NaN
}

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

const checks: Record<string, (simulation: Simulation, frame: ScopeFrame) => void> = {
  vcm: (_simulation, frame) => {
    const ucRms = rms(channelData(frame, 'ch2'))
    expect(ucRms).toBeGreaterThan(20)
    expect(ucRms).toBeLessThan(28)
  },
  'buck-voltage': (simulation) => {
    expect(blockOutput(simulation, 'lc', 0)).toBeCloseTo(12, 1)
  },
  'buck-current': (simulation) => {
    expect(blockOutput(simulation, 'lc', 1)).toBeCloseTo(2, 1)
  },
  'motor-speed': (simulation) => {
    expect(blockOutput(simulation, 'motor', 0)).toBeCloseTo(100, 0)
  },
  temperature: (simulation) => {
    const value = blockOutput(simulation, 'plant', 0)
    expect(value).toBeGreaterThan(55)
    expect(value).toBeLessThan(65)
  },
  'second-order': (simulation) => {
    expect(blockOutput(simulation, 'plant', 0)).toBeCloseTo(1, 2)
  },
  'grid-current': (_simulation, frame) => {
    const currentRms = rms(channelData(frame, 'ch2'))
    expect(currentRms).toBeGreaterThan(1.8)
    expect(currentRms).toBeLessThan(2.1)
  },
  'buck-cascade': (simulation) => {
    expect(blockOutput(simulation, 'lc', 0)).toBeCloseTo(12, 1)
    expect(blockOutput(simulation, 'lc', 1)).toBeCloseTo(6, 1)
  },
  'motor-cascade': (simulation) => {
    expect(blockOutput(simulation, 'motor-speed', 0)).toBeCloseTo(100, 0)
  },
  'motor-position': (simulation) => {
    expect(blockOutput(simulation, 'pos', 0)).toBeCloseTo(1, 2)
  },
  'signal-filter': (_simulation, frame) => {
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

    checks[example.id]?.(simulation, frame)
  })
})
