import { describe, expect, it } from 'vitest'
import { compileProject } from '../../src/engine/compile'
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

function projectWith(blocks: BlockInstance[], connections: Connection[] = []): Project {
  return {
    version: 1,
    meta: {
      name: 'function-test',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
    global: { tickRate: TICK_RATE, mode: 'max' },
    blocks,
    connections,
    components: [],
  }
}

function compileOrThrow(project: Project) {
  const compiled = compileProject(project)
  expect(compiled.issues.filter((issue) => issue.severity === 'error')).toEqual([])
  if (!compiled.simulation) {
    throw new Error('编译失败')
  }
  return compiled.simulation
}

function runFunction(params: Record<string, unknown>, ticks: number): number {
  const simulation = compileOrThrow(projectWith([block({ id: 'fn', type: 'function', params })]))
  simulation.advance(ticks)
  return simulation.blocks[0].outputValues[0]
}

describe('函数发生器波形', () => {
  it('正弦 / 余弦 / 方波 / 三角 / 锯齿 / 脉冲 / 直流', () => {
    const base = { amplitude: 2, frequency: 50, phase: 0, offset: 0, duty: 0.5 }
    expect(runFunction({ ...base, waveform: 'sine' }, 1)).toBeCloseTo(0)
    expect(runFunction({ ...base, waveform: 'sine' }, 101)).toBeCloseTo(2)
    expect(runFunction({ ...base, waveform: 'cosine' }, 1)).toBeCloseTo(2)
    expect(runFunction({ ...base, waveform: 'square' }, 1)).toBeCloseTo(2)
    expect(runFunction({ ...base, waveform: 'triangle' }, 101)).toBeCloseTo(2)
    expect(runFunction({ ...base, waveform: 'sawtooth' }, 1)).toBeCloseTo(-2)
    expect(runFunction({ ...base, waveform: 'pulse' }, 1)).toBeCloseTo(2)
    expect(runFunction({ ...base, waveform: 'dc' }, 1)).toBeCloseTo(2)
  })

  it('阶跃与斜坡按 startTime 起始', () => {
    const params = { amplitude: 2, frequency: 50, startTime: 0.001, offset: 0 }
    expect(runFunction({ ...params, waveform: 'step' }, 1)).toBeCloseTo(0)
    expect(runFunction({ ...params, waveform: 'step' }, 20)).toBeCloseTo(0)
    expect(runFunction({ ...params, waveform: 'step' }, 21)).toBeCloseTo(2)
    expect(runFunction({ ...params, waveform: 'ramp' }, 21)).toBeCloseTo(2 * 0.00005 * 1)
  })

  it('软启动包络线性上升', () => {
    const params = { waveform: 'dc', amplitude: 2, softStart: 0.01 }
    expect(runFunction(params, 1)).toBeCloseTo(0)
    expect(runFunction(params, 101)).toBeCloseTo(1)
    expect(runFunction(params, 201)).toBeCloseTo(2)
  })

  it('幅值与偏置参数端口可接变量', () => {
    const simulation = compileOrThrow(
      projectWith(
        [
          block({ id: 'amp', type: 'variable', params: { initial: 5 } }),
          block({ id: 'ofs', type: 'variable', params: { initial: 1 } }),
          block({
            id: 'fn',
            type: 'function',
            params: { waveform: 'dc', amplitude: 1, offset: 0 },
          }),
        ],
        [
          {
            id: 'c1',
            from: { blockId: 'amp', port: 'v' },
            to: { blockId: 'fn', port: 'amplitude' },
          },
          { id: 'c2', from: { blockId: 'ofs', port: 'v' }, to: { blockId: 'fn', port: 'offset' } },
        ],
      ),
    )
    // 输入统一规则：接线后设定值停用，从第一拍起直接使用输入信号
    simulation.advance(1)
    expect(simulation.blocks[2].outputValues[0]).toBeCloseTo(6)
    expect(simulation.getLiveParams().fn.amplitude).toBeCloseTo(5)
    expect(simulation.getLiveParams().fn.offset).toBeCloseTo(1)
    simulation.advance(1)
    expect(simulation.blocks[2].outputValues[0]).toBeCloseTo(6)
    expect(simulation.getLiveParams().fn.amplitude).toBeCloseTo(5)
    expect(simulation.getLiveParams().fn.offset).toBeCloseTo(1)
  })

  it('函数噪声同种子可复现、不同种子不同', () => {
    const run = (seed: number): number[] => {
      const simulation = compileOrThrow(
        projectWith([
          block({
            id: 'fn',
            type: 'function',
            params: { waveform: 'noise', amplitude: 1, noiseSeed: seed },
          }),
        ]),
      )
      const values: number[] = []
      for (let index = 0; index < 20; index += 1) {
        simulation.advance(1)
        values.push(simulation.blocks[0].outputValues[0])
      }
      return values
    }
    expect(run(7)).toEqual(run(7))
    expect(run(7)).not.toEqual(run(8))
  })
})

describe('变量块', () => {
  it('可写变量接受 set 输入', () => {
    const simulation = compileOrThrow(
      projectWith(
        [
          block({ id: 'src', type: 'variable', params: { initial: 7 } }),
          block({ id: 'dst', type: 'variable', params: { initial: 0, writable: true } }),
        ],
        [{ id: 'c1', from: { blockId: 'src', port: 'v' }, to: { blockId: 'dst', port: 'set' } }],
      ),
    )
    // 首次触发使用 initial=0，随后跟随 set 输入
    simulation.advance(1)
    expect(simulation.blocks[1].outputValues[0]).toBe(0)
    simulation.advance(1)
    expect(simulation.blocks[1].outputValues[0]).toBeCloseTo(7)
  })

  it('噪声方差与种子影响输出', () => {
    const run = (variance: number, seed: number): number => {
      const simulation = compileOrThrow(
        projectWith([
          block({
            id: 'v',
            type: 'variable',
            params: { initial: 0, noiseVariance: variance, noiseSeed: seed },
          }),
        ]),
      )
      simulation.advance(1)
      return simulation.blocks[0].outputValues[0]
    }
    expect(run(0, 42)).toBe(0)
    expect(run(1, 42)).not.toBe(0)
    expect(run(1, 42)).toBe(run(1, 42))
    expect(run(1, 43)).not.toBe(run(1, 42))
  })
})
