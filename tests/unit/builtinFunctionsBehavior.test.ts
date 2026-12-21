import { describe, expect, it } from 'vitest'
import { FunctionModuleHost } from '../../src/engine/functionRuntime'

const TICK_RATE = 20000
const TWO_PI = 2 * 3.1415926

interface ModuleRunner {
  call: (method: string, ...args: number[]) => unknown
}

function createRunner(moduleId: string, initArgs: Record<string, unknown> = {}): ModuleRunner {
  const host = new FunctionModuleHost(
    [],
    [{ id: 'default', moduleId, initArgs: structuredClone(initArgs) }],
    TICK_RATE,
  )
  host.ensureInstance('key', moduleId, 'default')
  return {
    call: (method, ...args) => host.callMethod('key', moduleId, 'default', method, args),
  }
}

function sampleAt(tick: number, frequency = 50): number {
  return Math.sin((TWO_PI * frequency * tick) / TICK_RATE)
}

function averageRms(values: number[]): number {
  return Math.sqrt(values.reduce((sum, value) => sum + value * value, 0) / values.length)
}

describe('其余内置函数对象功能验收', () => {
  it('SOGI 正交信号发生器输出等幅正交分量', () => {
    const runner = createRunner('builtin.module.sogi')
    for (let tick = 0; tick < 8000; tick += 1) {
      expect(runner.call('update', sampleAt(tick), 50)).toBeUndefined()
    }
    const last = runner.call('get') as { alpha: number; beta: number }
    expect(Math.hypot(last.alpha, last.beta)).toBeCloseTo(1, 2)
    runner.call('reset')
    const reset = runner.call('get') as { alpha: number; beta: number }
    expect(reset.alpha).toBeCloseTo(0, 12)
    expect(reset.beta).toBeCloseTo(0, 12)
  })

  it('谐波抑制函数对象保留 50 Hz、抑制 100 Hz', () => {
    const baseArgs = {
      gain_2: 1,
      gain_3: 0,
      gain_5: 0,
      grid_freq: 50,
      out_min: -1e6,
      out_max: 1e6,
      initial_value: 0,
    }
    const pass = createRunner('builtin.module.harmonic', baseArgs)
    for (let tick = 0; tick < 20000; tick += 1) {
      pass.call('update', sampleAt(tick, 50))
    }
    const passValues: number[] = []
    for (let tick = 20000; tick < 24000; tick += 1) {
      passValues.push(pass.call('update', sampleAt(tick, 50)) as number)
    }
    expect(averageRms(passValues)).toBeCloseTo(Math.SQRT1_2, 2)

    const block = createRunner('builtin.module.harmonic', baseArgs)
    for (let tick = 0; tick < 20000; tick += 1) {
      block.call('update', sampleAt(tick, 100))
    }
    const blockValues: number[] = []
    for (let tick = 20000; tick < 24000; tick += 1) {
      blockValues.push(block.call('update', sampleAt(tick, 100)) as number)
    }
    expect(averageRms(blockValues)).toBeLessThan(0.001)
  })

  it('SPLL 锁定 50 Hz 并输出单位正余弦', () => {
    const runner = createRunner('builtin.module.spll', {
      grid_freq: 50,
      omega_n: 125.663704,
      zeta: 0.707,
    })
    for (let tick = 0; tick < 8000; tick += 1) {
      expect(runner.call('update', sampleAt(tick))).toBeUndefined()
    }
    const last = runner.call('get') as {
      fo: number
      theta: number
      sine: number
      cosine: number
      u_Q: number
      u_D: number
    }
    expect(last.fo).toBeCloseTo(50, 1)
    expect(last.theta).toBeGreaterThanOrEqual(0)
    expect(last.theta).toBeLessThan(TWO_PI)
    expect(last.sine * last.sine + last.cosine * last.cosine).toBeCloseTo(1, 5)
    expect(Math.abs(last.u_Q)).toBeLessThan(0.01)
    expect(last.u_D).toBeCloseTo(-1, 2)
  })

  it('正弦分析器函数对象输出基波 RMS、频率、幅值与就绪脉冲', () => {
    const runner = createRunner('builtin.module.sin-analyzer', {
      grid_freq: 50,
      min_freq: 45,
      max_freq: 55,
      zcd_threshold: 0.01,
    })
    for (let tick = 0; tick < 8000; tick += 1) {
      expect(runner.call('update', sampleAt(tick))).toBeUndefined()
    }
    const last = runner.call('get') as Record<string, number>
    expect(last.rms).toBeCloseTo(Math.SQRT1_2, 2)
    expect(last.freq).toBeCloseTo(50, 1)
    expect(last.amplitude).toBeCloseTo(1, 2)
    expect(last.rms_total).toBeCloseTo(Math.SQRT1_2, 3)
    expect(Math.abs(last.dc_offset)).toBeLessThan(0.001)
    expect(last.locked).toBe(1)

    let pulses = 0
    for (let tick = 8000; tick < 12000; tick += 1) {
      runner.call('update', sampleAt(tick))
      if (runner.call('dataReady') === 1) {
        pulses += 1
      }
    }
    expect(pulses).toBeGreaterThanOrEqual(3)
  })

  it('单相功率计函数对象输出同相 P/Q/S/PF 与 RMS', () => {
    const runner = createRunner('builtin.module.power-meter', {
      grid_freq: 50,
      min_freq: 45,
      max_freq: 55,
    })
    for (let tick = 0; tick < 8000; tick += 1) {
      expect(runner.call('update', sampleAt(tick), sampleAt(tick))).toBeUndefined()
    }
    const last = runner.call('get') as Record<string, number>
    expect(last.active_power).toBeCloseTo(0.5, 2)
    expect(Math.abs(last.reactive_power)).toBeLessThan(0.001)
    expect(last.apparent_power).toBeCloseTo(0.5, 2)
    expect(last.power_factor).toBeCloseTo(1, 2)
    expect(last.rms_voltage).toBeCloseTo(Math.SQRT1_2, 2)
    expect(last.rms_current).toBeCloseTo(Math.SQRT1_2, 2)
    expect(last.freq).toBeCloseTo(50, 1)
    expect(last.locked).toBe(1)

    let pulses = 0
    for (let tick = 8000; tick < 12000; tick += 1) {
      runner.call('update', sampleAt(tick), sampleAt(tick))
      if (runner.call('dataReady') === 1) {
        pulses += 1
      }
    }
    expect(pulses).toBeGreaterThanOrEqual(3)
  })

  it('MPPT 函数对象按扰动周期与功率变化方向调整占空比', () => {
    const runner = createRunner('builtin.module.mppt', {
      step: 0.1,
      min_duty: 0,
      max_duty: 1,
      period: 2,
    })
    expect(runner.call('update', 10, 1)).toBe(0)
    expect(runner.call('update', 10, 1)).toBeCloseTo(0.1, 12)
    expect(runner.call('update', 10, 1)).toBeCloseTo(0.1, 12)
    // 功率从 10 降到 5，方向反转，占空比减 0.1
    expect(runner.call('update', 5, 1)).toBeCloseTo(0, 12)
    expect(runner.call('update', 5, 1)).toBeCloseTo(0, 12)
    // 功率不变不再反向，继续反向扰动时在下限处限幅
    expect(runner.call('update', 5, 1)).toBeCloseTo(0, 12)
    expect(runner.call('reset')).toBeUndefined()
    expect((runner.call('get') as { out: number }).out).toBe(0)
  })

  it('P / PI / PD / PID 函数对象与离散公式一致', () => {
    const p = createRunner('builtin.module.p', {
      kp: 2,
      out_min: -5,
      out_max: 5,
      initial_output: 0,
    })
    expect(p.call('update', 0, 1)).toBeCloseTo(2, 12)
    expect(p.call('update', 2, 1)).toBeCloseTo(-2, 12)
    expect(p.call('update', 0, 5)).toBeCloseTo(5, 12)
    expect(p.call('reset', 1)).toBeUndefined()
    expect((p.call('get') as { out: number }).out).toBeCloseTo(1, 12)

    const pi = createRunner('builtin.module.pi', {
      kp: 2,
      ki: 3,
      out_min: -10,
      out_max: 10,
      initial_output: 0,
    })
    expect(pi.call('update', 0, 1)).toBeCloseTo(5, 12)
    expect(pi.call('update', 0, 1)).toBeCloseTo(8, 12)
    expect(pi.call('update', 0, 1)).toBeCloseTo(10, 12)
    expect(pi.call('reset', 2)).toBeUndefined()
    expect((pi.call('get') as { out: number }).out).toBeCloseTo(2, 12)

    const pd = createRunner('builtin.module.pd', {
      kp: 1,
      kd: 1,
      out_min: -100,
      out_max: 100,
      initial_output: 0,
    })
    expect(pd.call('update', 0, 1)).toBeCloseTo(1, 12)
    expect(pd.call('update', 0, 2)).toBeCloseTo(2, 12)
    expect(pd.call('update', 0, 4)).toBeCloseTo(5, 12)

    const pid = createRunner('builtin.module.pid', {
      kp: 1,
      ki: 0.5,
      kd: 0.25,
      out_min: -100,
      out_max: 100,
      initial_output: 0,
    })
    expect(pid.call('update', 0, 1)).toBeCloseTo(1.5, 12)
    expect(pid.call('update', 0, 1)).toBeCloseTo(2, 12)
    expect(pid.call('update', 0, 1)).toBeCloseTo(2.5, 12)
    expect(pid.call('update', 0, 2)).toBeCloseTo(4.75, 12)
  })

  it('PR / QPR 函数对象比例为 1 且谐振通路工作', () => {
    const pr = createRunner('builtin.module.pr', {
      kp: 1,
      kr: 0,
      f0: 50,
      out_min: -10,
      out_max: 10,
    })
    expect(pr.call('update', 2, 5)).toBeCloseTo(3, 12)
    pr.call('reset')
    expect((pr.call('get') as { out: number }).out).toBeCloseTo(0, 12)

    const qpr = createRunner('builtin.module.qpr', {
      kp: 2,
      kr: 100,
      f0: 50,
      wc: 5,
      out_min: -100,
      out_max: 100,
      initial_output: 0,
    })
    const first = qpr.call('update', 0, 1) as number
    // 首拍谐振状态为 0：u = kp·e + b0·e
    const k = 2 * TICK_RATE
    const w0 = TWO_PI * 50
    const wc = TWO_PI * 5
    const a0 = k * k + 2 * wc * k + w0 * w0
    const b0 = (2 * 100 * wc * k) / a0
    expect(first).toBeCloseTo(2 + b0, 10)
    expect(qpr.call('reset', 1)).toBeUndefined()
    expect((qpr.call('get') as { out: number }).out).toBe(1)
  })

  it('Boost / 四管 Buck-Boost / 全桥逆变功率级函数对象稳态正确', () => {
    const cases = [
      {
        id: 'builtin.module.half-bridge-boost',
        d: 0.5,
        vin: 12,
        ticks: TICK_RATE,
        expected: { v_out: 24, i_L: 0.96, i_load: 0.48, i_in: 0.96, i_C: 0 },
      },
      {
        id: 'builtin.module.four-switch-buck-boost',
        d: 0.5,
        vin: 12,
        ticks: TICK_RATE,
        expected: { v_out: 12, i_L: 0.48, i_load: 0.24, i_in: 0.24, i_C: 0 },
      },
      {
        id: 'builtin.module.full-bridge-inverter',
        d: 0.75,
        vin: 48,
        ticks: Math.round(TICK_RATE * 0.6),
        expected: { v_out: 24, v_bridge: 24, i_L: 2, i_load: 2, i_in: 1, i_C: 0 },
      },
    ]
    for (const testCase of cases) {
      const runner = createRunner(testCase.id, { dead_time: 0 })
      let last: Record<string, number> = {}
      for (let tick = 0; tick < testCase.ticks; tick += 1) {
        last = runner.call('update', testCase.d, testCase.vin) as Record<string, number>
      }
      for (const [key, value] of Object.entries(testCase.expected)) {
        if (key === 'v_out' || key === 'v_bridge') {
          expect(last[key], `${testCase.id} ${key}`).toBeCloseTo(value, 1)
        } else {
          expect(last[key], `${testCase.id} ${key}`).toBeCloseTo(value, 2)
        }
      }
    }
  })
})
