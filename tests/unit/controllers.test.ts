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
    derivativeMode: 'error',
    ffEnabled: false,
    initialOutput: 0,
    ...overrides,
  }
}

describe('PID 控制器（与 STM32 模板同步）', () => {
  it('P-only 位置式输出 Kp·e 并在限幅内', () => {
    const pid = new PidController(baseParams({ kp: 2 }), false)
    expect(pid.step(3, 0, 0, 0.001)).toBeCloseTo(6)

    const limited = new PidController(baseParams({ kp: 10, outMax: 1 }), false)
    expect(limited.step(1, 0, 0, 0.001)).toBe(1)
  })

  it('增量式 PI：Δu = Kp·Δe + Ki·e（Ki 不乘 dt）', () => {
    const pid = new PidController(baseParams({ ki: 5 }), true)
    let output = 0
    for (let index = 0; index < 10; index += 1) {
      output = pid.step(1, 0, 0, 0.01)
    }
    expect(output).toBeCloseTo(50)
  })

  it('增量式 PI 的初值作为输出累加器起点', () => {
    const pid = new PidController(baseParams({ ki: 5, initialOutput: 0.5 }), true)
    expect(pid.step(1, 0, 0, 0.01)).toBeCloseTo(5.5)
  })

  it('增量式结构输出限幅即为抗饱和，反向误差立即退饱和', () => {
    const pid = new PidController(baseParams({ kp: 1, ki: 10, outMin: -1, outMax: 1 }), true)
    for (let index = 0; index < 200; index += 1) {
      expect(pid.step(1, 0, 0, 0.001)).toBe(1)
    }
    expect(pid.step(-1, 0, 0, 0.001)).toBe(-1)
  })

  it('增量式微分使用误差变化率 D = Kd·de/dt', () => {
    const pid = new PidController(
      baseParams({ kp: 0, kd: 1, tf: 0, outMin: -1e6, outMax: 1e6 }),
      true,
    )
    expect(pid.step(0, 0, 0, 0.01)).toBe(0)
    expect(pid.step(1, 0, 0, 0.01)).toBeCloseTo(100)
  })

  it('增量式微分按 ΔD 持续累加', () => {
    const pid = new PidController(
      baseParams({ kp: 0, kd: 1, tf: 0, outMin: -1e6, outMax: 1e6 }),
      true,
    )
    expect(pid.step(0, 0, 0, 0.01)).toBe(0)
    expect(pid.step(1, 0, 0, 0.01)).toBeCloseTo(100)
    expect(pid.step(3, 0, 0, 0.01)).toBeCloseTo(200)
    expect(pid.step(6, 0, 0, 0.01)).toBeCloseTo(300)
  })

  it('前馈未连接 / 未启用时按 0 处理', () => {
    const pid = new PidController(baseParams({ kp: 1, ffEnabled: true }), true)
    expect(pid.step(0, 0, 0, 0.001)).toBe(0)
    const ffPid = new PidController(baseParams({ kp: 0, ffEnabled: true }), true)
    expect(ffPid.step(0, 0, 2, 0.001)).toBe(2)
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
      components: [],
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
