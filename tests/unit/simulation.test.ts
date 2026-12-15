import { describe, expect, it } from 'vitest'
import { compileProject } from '../../src/engine/compile'
import { SimulationError } from '../../src/engine/simulation'
import type { BlockInstance, Connection, Project } from '../../src/schema/project'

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
      name: 'test',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
    global: { tickRate: 20000, mode: 'max' },
    blocks,
    connections,
    components: [],
  }
}

describe('仿真引擎', () => {
  it('无环连线在同一 tick 内即时传播', () => {
    const project = projectWith(
      [
        block({ id: 'v1', type: 'variable', params: { initial: 1 } }),
        block({ id: 'g1', type: 'gain', params: { k: 2 } }),
        block({
          id: 's1',
          type: 'scope',
          params: { bufferSize: 1000, timeWindow: 1 },
        }),
      ],
      [
        {
          id: 'c1',
          from: { blockId: 'v1', port: 'v' },
          to: { blockId: 'g1', port: 'u' },
        },
        {
          id: 'c2',
          from: { blockId: 'g1', port: 'y' },
          to: { blockId: 's1', port: 'ch1' },
        },
      ],
    )

    const { simulation, issues } = compileProject(project)
    expect(issues.filter((issue) => issue.severity === 'error')).toEqual([])
    expect(simulation).not.toBeNull()
    if (!simulation) {
      return
    }

    simulation.advance(3)
    const frame = simulation.getScopeFrames()[0]
    expect(frame).toBeDefined()
    expect(frame.channels[0].portId).toBe('ch1')
    const values = Array.from(frame.channels[0].data)
    expect(values[0]).toBe(2)
    expect(values[1]).toBe(2)
    expect(values[2]).toBe(2)
  })

  it('控制器周期 dt 与复位行为由触发器决定（基础块）', () => {
    const project = projectWith(
      [
        block({
          id: 'f1',
          type: 'function',
          params: { waveform: 'step', amplitude: 1, startTime: 0 },
          trigger: { period: 10, offset: 0, priority: 0 },
        }),
        block({ id: 'g1', type: 'gain', params: { k: 3 } }),
      ],
      [
        {
          id: 'c1',
          from: { blockId: 'f1', port: 'y' },
          to: { blockId: 'g1', port: 'u' },
        },
      ],
    )
    const { simulation } = compileProject(project)
    expect(simulation).not.toBeNull()
    if (!simulation) {
      return
    }

    simulation.advance(1)
    expect(Array.from(simulation.blocks[0].outputValues)).toEqual([1])
    expect(Array.from(simulation.blocks[1].outputValues)).toEqual([3])
    simulation.advance(9)
    expect(Array.from(simulation.blocks[1].outputValues)).toEqual([3])
    simulation.advance(1)
    expect(Array.from(simulation.blocks[0].outputValues)).toEqual([1])
    expect(Array.from(simulation.blocks[1].outputValues)).toEqual([3])
  })

  it('反馈环回边读取上一 tick，环内前向路径仍同 tick 传播', () => {
    const project = projectWith(
      [
        block({ id: 'v1', type: 'variable', params: { initial: 1 } }),
        block({ id: 's1', type: 'sum', params: { signs: [1, 1, 0, 0] } }),
        block({ id: 'g1', type: 'gain', params: { k: 0.5 } }),
      ],
      [
        { id: 'c1', from: { blockId: 'v1', port: 'v' }, to: { blockId: 's1', port: 'a' } },
        { id: 'c2', from: { blockId: 's1', port: 'y' }, to: { blockId: 'g1', port: 'u' } },
        { id: 'c3', from: { blockId: 'g1', port: 'y' }, to: { blockId: 's1', port: 'b' } },
      ],
    )
    const { simulation } = compileProject(project)
    expect(simulation).not.toBeNull()
    if (!simulation) {
      return
    }

    const output = (id: string) =>
      simulation.blocks.find((entry) => entry.id === id)?.outputValues[0]
    simulation.advance(1)
    expect(output('s1')).toBeCloseTo(1)
    expect(output('g1')).toBeCloseTo(0.5)
    simulation.advance(1)
    expect(output('s1')).toBeCloseTo(1.5)
    expect(output('g1')).toBeCloseTo(0.75)
  })

  it('单位延迟块显式保留上一 tick 的值', () => {
    const project = projectWith(
      [
        block({ id: 'v1', type: 'variable', params: { initial: 1 } }),
        block({ id: 'd1', type: 'unitDelay' }),
        block({ id: 'g1', type: 'gain', params: { k: 2 } }),
      ],
      [
        { id: 'c1', from: { blockId: 'v1', port: 'v' }, to: { blockId: 'd1', port: 'u' } },
        { id: 'c2', from: { blockId: 'd1', port: 'y' }, to: { blockId: 'g1', port: 'u' } },
      ],
    )
    const { simulation } = compileProject(project)
    expect(simulation).not.toBeNull()
    if (!simulation) {
      return
    }

    simulation.advance(1)
    expect(simulation.blocks.find((entry) => entry.id === 'd1')?.outputValues[0]).toBe(0)
    expect(simulation.blocks.find((entry) => entry.id === 'g1')?.outputValues[0]).toBe(0)
    simulation.advance(1)
    expect(simulation.blocks.find((entry) => entry.id === 'd1')?.outputValues[0]).toBe(1)
    expect(simulation.blocks.find((entry) => entry.id === 'g1')?.outputValues[0]).toBe(2)
  })

  it('运行中参数修改在下一 tick 生效', () => {
    const project = projectWith(
      [
        block({ id: 'v1', type: 'variable', params: { initial: 1 } }),
        block({ id: 'g1', type: 'gain', params: { k: 1 } }),
      ],
      [
        {
          id: 'c1',
          from: { blockId: 'v1', port: 'v' },
          to: { blockId: 'g1', port: 'u' },
        },
      ],
    )
    const { simulation } = compileProject(project)
    expect(simulation).not.toBeNull()
    if (!simulation) {
      return
    }

    simulation.advance(2)
    expect(simulation.blocks[1].outputValues[0]).toBe(1)
    simulation.updateParams('g1', { k: 5 })
    simulation.advance(1)
    expect(simulation.blocks[1].outputValues[0]).toBe(5)
  })

  it('相同种子的噪声可复现，不同种子不同', () => {
    const makeProject = (seed: number) =>
      projectWith(
        [
          block({
            id: 'v1',
            type: 'function',
            params: { waveform: 'noise', amplitude: 1, noiseSeed: seed },
          }),
        ],
        [],
      )

    const run = (seed: number): number[] => {
      const { simulation } = compileProject(makeProject(seed))
      if (!simulation) {
        throw new Error('编译失败')
      }
      const values: number[] = []
      for (let tick = 0; tick < 20; tick += 1) {
        simulation.advance(1)
        values.push(simulation.blocks[0].outputValues[0])
      }
      return values
    }

    expect(run(42)).toEqual(run(42))
    expect(run(42)).not.toEqual(run(43))
  })

  it('输出 NaN / Inf 时抛出 SimulationError', () => {
    const project = projectWith(
      [
        block({ id: 'v1', type: 'variable', params: { initial: Number.MAX_VALUE } }),
        block({ id: 'g1', type: 'gain', params: { k: 10 } }),
      ],
      [
        {
          id: 'c1',
          from: { blockId: 'v1', port: 'v' },
          to: { blockId: 'g1', port: 'u' },
        },
      ],
    )
    const { simulation } = compileProject(project)
    expect(simulation).not.toBeNull()
    if (!simulation) {
      return
    }
    try {
      simulation.advance(1)
      expect.fail('应当抛出 SimulationError')
    } catch (error) {
      expect(error).toBeInstanceOf(SimulationError)
      if (!(error instanceof SimulationError)) {
        return
      }
      expect(error.message).toContain('元件「g1」')
      expect(error.message).toContain('输出 y')
      expect(error.message).toContain('tick 0')
      expect(error.message).toContain('+Infinity')
      expect(error.message).toContain('输入：u=')
      expect(error.message).toContain('参数：k=10')
      expect(error.details.blockId).toBe('g1')
      expect(error.details.portId).toBe('y')
      expect(error.details.tick).toBe(0)
      expect(error.details.value).toBe(Number.POSITIVE_INFINITY)
    }
  })

  it('非法参数与未连接必需输入阻止编译', () => {
    const project = projectWith([block({ id: 'g1', type: 'gain', params: { k: 1 } })], [])
    const { simulation, issues } = compileProject(project)
    expect(simulation).toBeNull()
    expect(issues.some((issue) => issue.message.includes('必需输入'))).toBe(true)
  })
})
