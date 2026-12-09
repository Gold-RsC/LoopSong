import { describe, expect, it } from 'vitest'
import { compileProject } from '../../src/engine/compile'
import type { BlockInstance, Connection, Project } from '../../src/schema/project'

const TICK_RATE = 20000
const TICKS = 20000

function buildProject(): Project {
  const blocks: BlockInstance[] = []
  const connections: Connection[] = []

  blocks.push({
    id: 'scope-a',
    type: 'scope',
    name: '基准示波器 A',
    position: { x: 0, y: 0 },
    params: { bufferSize: 100000, timeWindow: 0.05 },
    trigger: { period: 1, offset: 0, priority: 0 },
  })
  blocks.push({
    id: 'scope-b',
    type: 'scope',
    name: '基准示波器 B',
    position: { x: 0, y: 0 },
    params: { bufferSize: 100000, timeWindow: 0.05 },
    trigger: { period: 1, offset: 0, priority: 0 },
  })

  let gainCount = 0
  for (let channel = 0; channel < 16; channel += 1) {
    const functionId = `fn-${channel}`
    blocks.push({
      id: functionId,
      type: 'function',
      name: `源 ${channel + 1}`,
      position: { x: 0, y: 0 },
      params: {
        waveform: channel % 2 === 0 ? 'sine' : 'cosine',
        amplitude: 1,
        frequency: 50,
        phase: 0,
        offset: 0,
      },
      trigger: { period: 1, offset: 0, priority: 0 },
    })

    const chainLength = channel < 6 ? 12 : 11
    let source = { blockId: functionId, port: 'y' }
    for (let stage = 0; stage < chainLength; stage += 1) {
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

    const scopeId = channel < 8 ? 'scope-a' : 'scope-b'
    const channelPort = `ch${(channel % 8) + 1}`
    connections.push({
      id: `c-scope-${channel}`,
      from: source,
      to: { blockId: scopeId, port: channelPort },
    })
  }

  return {
    version: 1,
    meta: {
      name: '20k 大规模基准',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
    global: { tickRate: TICK_RATE, mode: 'max' },
    blocks,
    connections,
    components: [],
  }
}

describe('20k 吞吐基准（200 块 / 16 通道）', () => {
  it('在 1 s 墙钟内完成 20,000 tick', () => {
    const project = buildProject()
    expect(project.blocks).toHaveLength(200)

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
      `[benchmark-large] 编译 ${compileMs.toFixed(1)} ms；200 块 / 16 通道 / ${TICKS} tick：${elapsed.toFixed(1)} ms`,
    )

    expect(simulation.tick).toBe(TICKS)
    expect(elapsed).toBeLessThan(1000)

    const frames = simulation.getScopeFrames()
    expect(frames).toHaveLength(2)
    expect(frames[0].channels).toHaveLength(8)
    expect(frames[1].channels).toHaveLength(8)
  })
})
