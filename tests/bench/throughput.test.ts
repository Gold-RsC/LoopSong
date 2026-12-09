import { describe, expect, it } from 'vitest'
import { compileProject } from '../../src/engine/compile'
import type { BlockInstance, Connection, Project } from '../../src/schema/project'

const TICK_RATE = 20000
const TICKS = 20000

function buildProject(): Project {
  const blocks: BlockInstance[] = []
  const connections: Connection[] = []
  const chainLengths = [12, 12, 12, 11, 11, 11, 11, 11]

  blocks.push({
    id: 'scope',
    type: 'scope',
    name: '基准示波器',
    position: { x: 0, y: 0 },
    params: { bufferSize: 100000, timeWindow: 0.05 },
    trigger: { period: 1, offset: 0, priority: 0 },
  })

  let gainCount = 0
  for (let channel = 0; channel < 8; channel += 1) {
    const functionId = `fn-${channel}`
    blocks.push({
      id: functionId,
      type: 'function',
      name: `源 ${channel + 1}`,
      position: { x: 0, y: 0 },
      params: {
        waveform: 'sine',
        amplitude: 1,
        frequency: 50,
        phase: 0,
        offset: 0,
      },
      trigger: { period: 1, offset: 0, priority: 0 },
    })

    let source = { blockId: functionId, port: 'y' }
    for (let stage = 0; stage < chainLengths[channel]; stage += 1) {
      const gainId = `gain-${gainCount}`
      gainCount += 1
      blocks.push({
        id: gainId,
        type: 'gain',
        name: `增益 ${gainCount}`,
        position: { x: 0, y: 0 },
        params: { k: 1 },
        trigger: { period: 1, offset: 0, priority: 0 },
      })
      connections.push({
        id: `c-${gainId}`,
        from: source,
        to: { blockId: gainId, port: 'u' },
      })
      source = { blockId: gainId, port: 'y' }
    }

    connections.push({
      id: `c-scope-${channel}`,
      from: source,
      to: { blockId: 'scope', port: `ch${channel + 1}` },
    })
  }

  return {
    version: 1,
    meta: {
      name: '20k 基准',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
    global: { tickRate: TICK_RATE, mode: 'max' },
    blocks,
    connections,
    components: [],
  }
}

describe('20k 吞吐基准（M2）', () => {
  it('100 块 / 8 通道在 1 s 墙钟内完成 20,000 tick', () => {
    const project = buildProject()
    expect(project.blocks).toHaveLength(100)

    const compileStart = performance.now()
    const { simulation, issues } = compileProject(project)
    const compileMs = performance.now() - compileStart

    expect(issues.filter((issue) => issue.severity === 'error')).toEqual([])
    expect(simulation).not.toBeNull()
    if (!simulation) {
      return
    }

    simulation.advance(1000)
    simulation.reset()

    const start = performance.now()
    simulation.advance(TICKS)
    const elapsed = performance.now() - start

    console.log(
      `[benchmark] 编译 ${compileMs.toFixed(1)} ms；100 块 / 8 通道 / ${TICKS} tick：${elapsed.toFixed(1)} ms`,
    )

    expect(simulation.tick).toBe(TICKS)
    expect(elapsed).toBeLessThan(1000)

    const frame = simulation.getScopeFrames()[0]
    expect(frame.channels).toHaveLength(8)
    expect(frame.time.length).toBeGreaterThan(0)
  })
})
