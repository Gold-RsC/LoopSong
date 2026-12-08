import { describe, expect, it } from 'vitest'
import { PidController } from '../../src/engine/controllers/pid'
import { ResonantController } from '../../src/engine/controllers/resonant'
import { compileProject } from '../../src/engine/compile'
import type { BlockInstance, Connection, Project } from '../../src/schema/project'

const TICK_RATE = 20000

function baseParams(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    kp: 0,
    ki: 0,
    kd: 0,
    tf: 0,
    outMin: -1e9,
    outMax: 1e9,
    antiWindup: 'none',
    kb: 0,
    derivativeMode: 'error',
    ffEnabled: false,
    ...overrides,
  }
}

describe('PID 控制器', () => {
  it('P-only 输出 Kp·e 并在限幅内', () => {
    const pid = new PidController(baseParams({ kp: 2 }))
    expect(pid.step(3, 0, 0, 0.001)).toBeCloseTo(6)

    const limited = new PidController(baseParams({ kp: 10, outMax: 1 }))
    expect(limited.step(1, 0, 0, 0.001)).toBe(1)
  })

  it('积分项按 Ki·e·dt 累积', () => {
    const pid = new PidController(baseParams({ ki: 5 }))
    let output = 0
    for (let index = 0; index < 10; index += 1) {
      output = pid.step(1, 0, 0, 0.01)
    }
    expect(output).toBeCloseTo(0.5)
  })

  it('条件积分抗饱和阻止积分饱和', () => {
    const pid = new PidController(
      baseParams({ kp: 1, ki: 10, outMin: -1, outMax: 1, antiWindup: 'conditional' }),
    )
    for (let index = 0; index < 200; index += 1) {
      expect(pid.step(1, 0, 0, 0.001)).toBe(1)
    }
    let output = 1
    for (let index = 0; index < 200; index += 1) {
      output = pid.step(0, 0, 0, 0.001)
    }
    expect(Math.abs(output)).toBeLessThan(0.1)
  })

  it('无抗饱和时积分会保持饱和', () => {
    const pid = new PidController(
      baseParams({ kp: 1, ki: 10, outMin: -1, outMax: 1, antiWindup: 'none' }),
    )
    for (let index = 0; index < 200; index += 1) {
      pid.step(1, 0, 0, 0.001)
    }
    let output = 0
    for (let index = 0; index < 200; index += 1) {
      output = pid.step(0, 0, 0, 0.001)
    }
    expect(output).toBe(1)
  })

  it('微分项按误差变化率计算', () => {
    const pid = new PidController(baseParams({ kp: 0, kd: 1, tf: 0, outMin: -1e6, outMax: 1e6 }))
    pid.step(0, 0, 0, 0.01)
    const output = pid.step(1, 0, 0, 0.01)
    expect(output).toBeCloseTo(100)
  })
})

describe('PR / QPR 控制器', () => {
  function resonantPeak(kind: 'pr' | 'qpr', f0: number): number {
    const params: Record<string, unknown> = {
      kp: 0,
      kr: 100,
      f0,
      wc: 5,
      outMin: -1e9,
      outMax: 1e9,
      ffEnabled: false,
    }
    const controller = new ResonantController(params, kind, TICK_RATE, 1)
    const dt = 1 / TICK_RATE
    let peak = 0
    for (let tick = 0; tick < TICK_RATE; tick += 1) {
      const time = tick * dt
      const error = Math.sin(2 * Math.PI * f0 * time)
      const output = controller.step(error, 0)
      if (time > 0.5) {
        peak = Math.max(peak, Math.abs(output))
      }
    }
    return peak
  }

  it('PR 在谐振频率处产生增益', () => {
    expect(resonantPeak('pr', 50)).toBeGreaterThan(1)
  })

  it('QPR 在谐振频率处产生增益', () => {
    expect(resonantPeak('qpr', 50)).toBeGreaterThan(1)
  })

  it('QPR 参数变化后重算系数', () => {
    const params: Record<string, unknown> = {
      kp: 0,
      kr: 100,
      f0: 50,
      wc: 5,
      outMin: -1e9,
      outMax: 1e9,
      ffEnabled: false,
    }
    const controller = new ResonantController(params, 'qpr', TICK_RATE, 1)
    controller.reset()
    params.f0 = 60
    controller.syncParams()

    const dt = 1 / TICK_RATE
    let peak = 0
    for (let tick = 0; tick < TICK_RATE; tick += 1) {
      const time = tick * dt
      const output = controller.step(Math.sin(2 * Math.PI * 60 * time), 0)
      if (time > 0.5) {
        peak = Math.max(peak, Math.abs(output))
      }
    }
    expect(peak).toBeGreaterThan(1)
  })
})

describe('控制器与引擎集成', () => {
  it('P-only 通过 r/y 端口计算并保持 1 tick 延迟', () => {
    const blocks: BlockInstance[] = [
      {
        id: 'r',
        type: 'variable',
        name: '参考',
        position: { x: 0, y: 0 },
        params: { initial: 2 },
        trigger: { period: 1, offset: 0, priority: 0 },
      },
      {
        id: 'y',
        type: 'variable',
        name: '反馈',
        position: { x: 0, y: 0 },
        params: { initial: 1 },
        trigger: { period: 1, offset: 0, priority: 0 },
      },
      {
        id: 'ctrl',
        type: 'pOnly',
        name: 'P',
        position: { x: 0, y: 0 },
        params: { kp: 3 },
        trigger: { period: 1, offset: 0, priority: 0 },
      },
    ]
    const connections: Connection[] = [
      { id: 'c1', from: { blockId: 'r', port: 'v' }, to: { blockId: 'ctrl', port: 'r' } },
      { id: 'c2', from: { blockId: 'y', port: 'v' }, to: { blockId: 'ctrl', port: 'y' } },
    ]
    const project: Project = {
      version: 1,
      meta: {
        name: 'controller-test',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
      global: { tickRate: TICK_RATE, mode: 'max' },
      blocks,
      connections,
    }

    const { simulation, issues } = compileProject(project)
    expect(issues.filter((issue) => issue.severity === 'error')).toEqual([])
    expect(simulation).not.toBeNull()
    if (!simulation) {
      return
    }

    simulation.advance(1)
    const controller = simulation.blocks.find((block) => block.id === 'ctrl')
    expect(controller?.outputValues[0]).toBeCloseTo(3)
  })
})
