import { describe, expect, it } from 'vitest'
import { compileProject } from '../../src/engine/compile'
import { createVcmExample } from '../../src/examples/vcmProject'
import type { BlockInstance, Connection, Project } from '../../src/schema/project'

const TICK_RATE = 20000

function block(
  partial: Partial<BlockInstance> & Pick<BlockInstance, 'id' | 'type'>,
): BlockInstance {
  return {
    name: partial.id,
    position: { x: 0, y: 0 },
    params: {},
    trigger: { period: 1, offset: 0, priority: 0 },
    ...partial,
  }
}

function projectWith(blocks: BlockInstance[], connections: Connection[]): Project {
  return {
    version: 1,
    meta: {
      name: 'plants-test',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
    global: { tickRate: TICK_RATE, mode: 'max' },
    blocks,
    connections,
    components: [],
  }
}

function connect(
  id: string,
  fromBlock: string,
  fromPort: string,
  toBlock: string,
  toPort: string,
): Connection {
  return {
    id,
    from: { blockId: fromBlock, port: fromPort },
    to: { blockId: toBlock, port: toPort },
  }
}

function compileOrThrow(project: Project) {
  const compiled = compileProject(project)
  expect(compiled.issues.filter((issue) => issue.severity === 'error')).toEqual([])
  expect(compiled.simulation).not.toBeNull()
  if (!compiled.simulation) {
    throw new Error('编译失败')
  }
  return compiled.simulation
}

describe('数学 / 被控对象块', () => {
  it('积分器 y += u·dt', () => {
    const simulation = compileOrThrow(
      projectWith(
        [
          block({ id: 'v', type: 'variable', params: { initial: 1 } }),
          block({ id: 'i', type: 'integrator', params: { initial: 0 } }),
        ],
        [connect('c1', 'v', 'v', 'i', 'u')],
      ),
    )
    simulation.advance(1000)
    expect(simulation.blocks.find((entry) => entry.id === 'i')?.outputValues[0]).toBeCloseTo(
      0.05,
      6,
    )
  })

  it('饱和、增益与单位延迟', () => {
    const simulation = compileOrThrow(
      projectWith(
        [
          block({ id: 'v', type: 'variable', params: { initial: 5 } }),
          block({ id: 'sat', type: 'saturation', params: { min: -1, max: 1 } }),
          block({ id: 'bridge', type: 'gain', params: { k: 48 } }),
          block({ id: 'delay', type: 'unitDelay', params: {} }),
        ],
        [
          connect('c1', 'v', 'v', 'sat', 'u'),
          connect('c2', 'v', 'v', 'bridge', 'u'),
          connect('c3', 'v', 'v', 'delay', 'u'),
        ],
      ),
    )
    simulation.advance(1)
    expect(simulation.blocks.find((entry) => entry.id === 'sat')?.outputValues[0]).toBe(1)
    expect(simulation.blocks.find((entry) => entry.id === 'bridge')?.outputValues[0]).toBe(240)
    expect(simulation.blocks.find((entry) => entry.id === 'delay')?.outputValues[0]).toBe(0)
    simulation.advance(1)
    expect(simulation.blocks.find((entry) => entry.id === 'delay')?.outputValues[0]).toBe(5)
  })

  it('饱和 / 限幅的上下限可由输入信号动态决定', () => {
    const simulation = compileOrThrow(
      projectWith(
        [
          block({ id: 'u', type: 'variable', params: { initial: 5 } }),
          block({ id: 'lo', type: 'variable', params: { initial: 0 } }),
          block({ id: 'hi', type: 'variable', params: { initial: 3 } }),
          block({ id: 'clamp', type: 'saturation', params: { min: -1, max: 1 } }),
        ],
        [
          connect('c1', 'u', 'v', 'clamp', 'u'),
          connect('c2', 'lo', 'v', 'clamp', 'min'),
          connect('c3', 'hi', 'v', 'clamp', 'max'),
        ],
      ),
    )
    simulation.advance(1)
    expect(simulation.blocks.find((entry) => entry.id === 'clamp')?.outputValues[0]).toBe(3)

    simulation.updateParams('u', { initial: -2 })
    simulation.advance(1)
    expect(simulation.blocks.find((entry) => entry.id === 'clamp')?.outputValues[0]).toBe(0)
  })

  it('Scope CSV 包含表头与采样行', () => {
    const simulation = compileOrThrow(
      projectWith(
        [
          block({ id: 'v', type: 'variable', params: { initial: 2 } }),
          block({ id: 'scope', type: 'scope', params: { bufferSize: 100, timeWindow: 1 } }),
        ],
        [connect('c1', 'v', 'v', 'scope', 'ch1')],
      ),
    )
    simulation.advance(3)
    const csv = simulation.getScopeCsv('scope')
    expect(csv).not.toBeNull()
    const lines = (csv ?? '').trim().split(/\r?\n/)
    expect(lines[0]).toBe('time,ch1')
    expect(lines).toHaveLength(4)
  })
})

describe('VCM 示例工程', () => {
  it('可编译并稳定运行 0.2 s', () => {
    const project = createVcmExample()
    const { simulation, issues } = compileProject(project)
    expect(issues.filter((issue) => issue.severity === 'error')).toEqual([])
    expect(simulation).not.toBeNull()
    if (!simulation) {
      return
    }

    expect(() => simulation.advance(40000)).not.toThrow()
    const scope = simulation.getScopeFrames()[0]
    expect(scope.channels).toHaveLength(4)
    for (const channel of scope.channels) {
      for (const value of channel.data) {
        expect(Number.isFinite(value)).toBe(true)
      }
    }

    const uc = scope.channels[1].data
    let sum = 0
    for (const value of uc) {
      sum += value * value
    }
    const ucRms = Math.sqrt(sum / Math.max(1, uc.length))
    expect(ucRms).toBeGreaterThan(20)
    expect(ucRms).toBeLessThan(28)
  })
})
