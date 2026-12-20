import { describe, expect, it } from 'vitest'
import { hydrateBuiltinProject } from '../../src/components/hydrate'
import { evaluateProject } from '../../src/engine/testbench'
import { decodeProject, ProjectFormatError } from '../../src/schema/project'
import { testbenchSchema } from '../../src/schema/testbench'

function sineBlock(
  id: string,
  params: { amplitude?: number; frequency?: number; phase?: number; offset?: number } = {},
) {
  return {
    id,
    type: 'function',
    name: id,
    position: { x: 0, y: 0 },
    params: {
      waveform: 'sine',
      amplitude: params.amplitude ?? 1,
      frequency: params.frequency ?? 50,
      phase: params.phase ?? 0,
      offset: params.offset ?? 0,
    },
  }
}

function baseProject(
  blocks: unknown[],
  connections: unknown[],
  testbench: Record<string, unknown>,
  tickRate = 20000,
): Record<string, unknown> {
  return {
    version: 1,
    meta: {
      name: '指标测试',
      createdAt: '2026-12-20T00:00:00.000Z',
      updatedAt: '2026-12-20T00:00:00.000Z',
    },
    global: { tickRate, mode: 'realtime' },
    blocks,
    connections,
    components: [],
    testbench,
  }
}

function evaluate(raw: Record<string, unknown>) {
  const project = hydrateBuiltinProject(decodeProject(JSON.stringify(raw)))
  return evaluateProject(project, project.testbench!)
}

describe('新增单工况指标', () => {
  it('频率 / 周期 / AC 有效值 / THD 扩展', () => {
    const raw = baseProject([sineBlock('src', { amplitude: 10, frequency: 50, offset: 2 })], [], {
      seconds: 0.1,
      metrics: [
        { id: 'freq', type: 'frequencyHz', signal: 'src.y', min: 49.5, max: 50.5 },
        { id: 'period', type: 'period', signal: 'src.y', min: 0.0199, max: 0.0201 },
        { id: 'rms', type: 'rms', signal: 'src.y', min: 7.3, max: 7.4 },
        { id: 'ac', type: 'acRms', signal: 'src.y', min: 7.0, max: 7.15 },
        {
          id: 'thd',
          type: 'thd',
          signal: 'src.y',
          fundamentalHz: 50,
          maxOrder: 10,
          max: 0.5,
        },
      ],
    })
    const result = evaluate(raw)
    expect(result.passed).toBe(true)
    const metrics = Object.fromEntries(
      result.scenarios[0].metrics.map((metric) => [metric.id, metric]),
    )
    expect(metrics.freq.value).toBeGreaterThan(49.5)
    expect(metrics.freq.value).toBeLessThan(50.5)
    expect(metrics.period.value).toBeCloseTo(0.02, 3)
    expect(metrics.rms.value).toBeCloseTo(Math.sqrt(54), 1)
    expect(metrics.ac.value).toBeCloseTo(10 / Math.SQRT2, 1)
    expect(metrics.thd.value ?? 100).toBeLessThan(0.5)
    expect(metrics.thd.details).toMatchObject({ fundamentalHz: 50 })
    expect(Array.isArray(metrics.thd.details?.harmonics)).toBe(true)
    expect(metrics.thd.details?.effectiveWindow).toMatchObject({
      sampleCount: expect.any(Number),
    })
  })

  it('谐波含有率与主导谐波频率', () => {
    const raw = baseProject(
      [
        sineBlock('fund', { amplitude: 1, frequency: 50 }),
        sineBlock('third', { amplitude: 0.2, frequency: 150 }),
        { id: 'sum', type: 'sum', name: 'sum', position: { x: 200, y: 0 }, params: {} },
      ],
      [
        { id: 'c1', from: { blockId: 'fund', port: 'y' }, to: { blockId: 'sum', port: 'a' } },
        { id: 'c2', from: { blockId: 'third', port: 'y' }, to: { blockId: 'sum', port: 'b' } },
      ],
      {
        seconds: 0.1,
        metrics: [
          {
            id: 'h3',
            type: 'harmonicContent',
            signal: 'sum.y',
            fundamentalHz: 50,
            order: 3,
            min: 18,
            max: 22,
          },
          {
            id: 'hfreq',
            type: 'harmonicFrequency',
            signal: 'sum.y',
            fundamentalHz: 50,
            minOrder: 2,
            maxOrder: 10,
            min: 149,
            max: 151,
          },
          {
            id: 'thd',
            type: 'thd',
            signal: 'sum.y',
            fundamentalHz: 50,
            maxOrder: 10,
            min: 17,
            max: 23,
          },
        ],
      },
    )
    const result = evaluate(raw)
    expect(result.passed).toBe(true)
    const metrics = Object.fromEntries(
      result.scenarios[0].metrics.map((metric) => [metric.id, metric]),
    )
    expect(metrics.h3.value).toBeGreaterThan(18)
    expect(metrics.h3.value).toBeLessThan(22)
    expect(metrics.h3.details).toMatchObject({ order: 3, frequencyHz: 150 })
    expect(metrics.hfreq.value).toBeGreaterThan(149)
    expect(metrics.hfreq.value).toBeLessThan(151)
    expect(metrics.hfreq.details).toMatchObject({ order: 3 })
    expect(metrics.thd.value).toBeGreaterThan(17)
    expect(metrics.thd.value).toBeLessThan(23)
  })

  it('相位差：signal 超前 reference 为正', () => {
    const raw = baseProject(
      [
        sineBlock('ref', { amplitude: 1, frequency: 50, phase: 0 }),
        sineBlock('lead', { amplitude: 1, frequency: 50, phase: Math.PI / 2 }),
      ],
      [],
      {
        seconds: 0.1,
        metrics: [
          {
            id: 'phase',
            type: 'phaseDifferenceDeg',
            signal: 'lead.y',
            reference: 'ref.y',
            fundamentalHz: 50,
            min: 85,
            max: 95,
          },
        ],
      },
    )
    const result = evaluate(raw)
    expect(result.passed).toBe(true)
    const phase = result.scenarios[0].metrics[0]
    expect(phase.value).toBeCloseTo(90, 0)
    expect(phase.details).toMatchObject({ fundamentalHz: 50 })
  })

  it('功率、功率因数、效率与 RMS 比例', () => {
    const raw = baseProject(
      [
        sineBlock('vin', { amplitude: 10, frequency: 50 }),
        sineBlock('iin', { amplitude: 2, frequency: 50 }),
        sineBlock('vout', { amplitude: 9, frequency: 50 }),
        sineBlock('iout', { amplitude: 2, frequency: 50 }),
      ],
      [],
      {
        seconds: 0.1,
        metrics: [
          {
            id: 'power',
            type: 'power',
            signal: 'vin.y',
            voltage: 'vin.y',
            current: 'iin.y',
            window: { lastCycles: 2, fundamentalHz: 50 },
            min: 9.5,
            max: 10.5,
          },
          {
            id: 'pf',
            type: 'powerFactor',
            signal: 'vin.y',
            voltage: 'vin.y',
            current: 'iin.y',
            window: { lastCycles: 2, fundamentalHz: 50 },
            min: 0.98,
            max: 1.02,
          },
          {
            id: 'eff',
            type: 'efficiency',
            signal: 'vout.y',
            input: { voltage: 'vin.y', current: 'iin.y' },
            output: { voltage: 'vout.y', current: 'iout.y' },
            window: { lastCycles: 2, fundamentalHz: 50 },
            min: 0.88,
            max: 0.92,
          },
          {
            id: 'ratio',
            type: 'rmsRatio',
            signal: 'vin.y',
            reference: 'vout.y',
            window: { lastSeconds: 0.04 },
            min: 1.1,
            max: 1.12,
          },
        ],
      },
    )
    const result = evaluate(raw)
    expect(result.passed).toBe(true)
    const metrics = Object.fromEntries(
      result.scenarios[0].metrics.map((metric) => [metric.id, metric]),
    )
    expect(metrics.power.value).toBeCloseTo(10, 1)
    expect(metrics.pf.value).toBeCloseTo(1, 2)
    expect(metrics.eff.value).toBeCloseTo(0.9, 2)
    expect(metrics.ratio.value).toBeCloseTo(10 / 9, 2)
    expect(metrics.power.details).toMatchObject({ voltageRms: expect.any(Number) })
  })
})

describe('测试台窗口增强', () => {
  it('lastSeconds 只统计末段窗口，且可与事件配合', () => {
    const raw = baseProject(
      [
        sineBlock('src', { amplitude: 1, frequency: 50 }),
        { id: 'scope', type: 'scope', name: 'scope', position: { x: 200, y: 0 }, params: {} },
      ],
      [],
      {
        seconds: 0.1,
        events: [
          {
            id: 'amp-down',
            at: { seconds: 0.05 },
            actions: [{ path: 'src.inputValues.amplitude', value: 0.2 }],
          },
        ],
        metrics: [
          {
            id: 'tail-rms',
            type: 'rms',
            signal: 'src.y',
            window: { lastSeconds: 0.04 },
            min: 0.12,
            max: 0.16,
          },
          {
            id: 'full-rms',
            type: 'rms',
            signal: 'src.y',
            min: 0.5,
            max: 0.8,
          },
        ],
      },
      1000,
    )
    const result = evaluate(raw)
    expect(result.passed).toBe(true)
    const metrics = Object.fromEntries(
      result.scenarios[0].metrics.map((metric) => [metric.id, metric]),
    )
    expect(metrics['tail-rms'].value).toBeLessThan(0.2)
    expect(metrics['tail-rms'].details?.effectiveWindow).toMatchObject({
      fromSeconds: expect.closeTo(0.061, 1),
      toSeconds: 0.1,
    })
  })

  it('triggerOn 从指定信号边沿开始截取窗口', () => {
    const raw = baseProject([sineBlock('src', { amplitude: 1, frequency: 50 })], [], {
      seconds: 0.08,
      metrics: [
        {
          id: 'rms',
          type: 'rms',
          signal: 'src.y',
          window: {
            triggerOn: { signal: 'src.y', edge: 'rising', level: 0 },
            offsetSeconds: 0.005,
            durationSeconds: 0.01,
          },
          min: 0.65,
          max: 0.75,
        },
      ],
    })
    const result = evaluate(raw)
    expect(result.passed).toBe(true)
    const metric = result.scenarios[0].metrics[0]
    const effective = metric.details?.effectiveWindow as {
      fromSeconds: number
      toSeconds: number
      sampleCount: number
    }
    expect(effective.fromSeconds).toBeCloseTo(0.025, 3)
    expect(effective.toSeconds).toBeCloseTo(0.035, 3)
    expect(effective.sampleCount).toBeGreaterThan(190)
  })

  it('lastCycles 与整周期对齐信息写入 details，alignToCycles=false 可关闭', () => {
    const raw = baseProject([sineBlock('src', { amplitude: 1, frequency: 50 })], [], {
      seconds: 0.06,
      metrics: [
        {
          id: 'thd-aligned',
          type: 'thd',
          signal: 'src.y',
          fundamentalHz: 50,
          max: 1,
        },
        {
          id: 'thd-raw',
          type: 'thd',
          signal: 'src.y',
          fundamentalHz: 50,
          alignToCycles: false,
          max: 1,
        },
        {
          id: 'rms-cycles',
          type: 'rms',
          signal: 'src.y',
          window: { lastCycles: 2, fundamentalHz: 50 },
          min: 0.65,
          max: 0.75,
        },
      ],
    })
    const result = evaluate(raw)
    expect(result.passed).toBe(true)
    const metrics = Object.fromEntries(
      result.scenarios[0].metrics.map((metric) => [metric.id, metric]),
    )
    expect(metrics['thd-aligned'].details?.effectiveWindow).toMatchObject({ cycles: 3 })
    expect(metrics['thd-raw'].details?.effectiveWindow).not.toHaveProperty('cycles')
    expect(metrics['rms-cycles'].details?.effectiveWindow).toMatchObject({
      sampleCount: expect.any(Number),
    })
  })
})

describe('新增指标与窗口 schema 校验', () => {
  it('拒绝缺少必填字段或互斥窗口配置', () => {
    expect(
      testbenchSchema.safeParse({
        metrics: [{ type: 'power', signal: 'v', voltage: 'v' }],
      }).success,
    ).toBe(false)
    expect(
      testbenchSchema.safeParse({
        metrics: [
          {
            type: 'efficiency',
            signal: 'v',
            input: { voltage: 'vin', current: 'iin' },
          },
        ],
      }).success,
    ).toBe(false)
    expect(
      testbenchSchema.safeParse({
        metrics: [{ type: 'phaseDifferenceDeg', signal: 'a', reference: 1 }],
      }).success,
    ).toBe(false)
    expect(
      testbenchSchema.safeParse({
        metrics: [{ type: 'harmonicContent', signal: 'a', fundamentalHz: 50 }],
      }).success,
    ).toBe(false)
    expect(
      testbenchSchema.safeParse({
        metrics: [
          {
            type: 'rms',
            signal: 'a',
            window: { lastSeconds: 0.1, fromSeconds: 0 },
          },
        ],
      }).success,
    ).toBe(false)
  })

  it('工程内非法指标配置在 decodeProject 阶段报错', () => {
    const raw = baseProject([sineBlock('src')], [], {
      metrics: [{ type: 'power', signal: 'src.y' }],
    })
    expect(() => decodeProject(JSON.stringify(raw))).toThrow(ProjectFormatError)
  })
})
