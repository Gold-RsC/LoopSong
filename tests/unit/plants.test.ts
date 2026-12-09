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

  it('一阶惯性环节趋近稳态', () => {
    const simulation = compileOrThrow(
      projectWith(
        [
          block({ id: 'v', type: 'variable', params: { initial: 1 } }),
          block({ id: 'f', type: 'firstOrder', params: { k: 1, tau: 0.01 } }),
        ],
        [connect('c1', 'v', 'v', 'f', 'u')],
      ),
    )
    simulation.advance(2000)
    expect(simulation.blocks.find((entry) => entry.id === 'f')?.outputValues[0]).toBeGreaterThan(
      0.99,
    )
  })

  it('LC 对象同时输出电容电压与电感电流', () => {
    const simulation = compileOrThrow(
      projectWith(
        [
          block({ id: 'v', type: 'variable', params: { initial: 48 } }),
          block({ id: 'lc', type: 'lc', params: { l: 0.002, c: 0.00001, r: 12 } }),
        ],
        [connect('c1', 'v', 'v', 'lc', 'u')],
      ),
    )
    simulation.advance(1000)
    const lc = simulation.blocks.find((entry) => entry.id === 'lc')
    expect(lc?.outputValues[0]).toBeCloseTo(48, 0)
    expect(lc?.outputValues[1]).toBeCloseTo(4, 0)
  })

  it('状态空间一阶系统收敛到 1', () => {
    const simulation = compileOrThrow(
      projectWith(
        [
          block({ id: 'v', type: 'variable', params: { initial: 1 } }),
          block({
            id: 'ss',
            type: 'stateSpace',
            params: { a: [[-1000]], b: [1000], c: [1], d: 0 },
          }),
        ],
        [connect('c1', 'v', 'v', 'ss', 'u')],
      ),
    )
    simulation.advance(1000)
    expect(simulation.blocks.find((entry) => entry.id === 'ss')?.outputValues[0]).toBeGreaterThan(
      0.99,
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
