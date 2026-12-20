import { describe, expect, it } from 'vitest'
import { hydrateBuiltinProject } from '../../src/components/hydrate'
import { evaluateSeriesExpression, ExpressionError } from '../../src/engine/expression'
import { evaluateProject } from '../../src/engine/testbench'
import { decodeProject } from '../../src/schema/project'
import { testbenchSchema } from '../../src/schema/testbench'

function sineBlock(id: string, amplitude = 1) {
  return {
    id,
    type: 'function',
    name: id,
    position: { x: 0, y: 0 },
    params: { waveform: 'sine', amplitude, frequency: 50, phase: 0, offset: 0 },
  }
}

function project(
  blocks: unknown[],
  connections: unknown[],
  testbench: Record<string, unknown>,
  extra: Record<string, unknown> = {},
  tickRate = 1000,
): Record<string, unknown> {
  return {
    version: 1,
    meta: {
      name: '高级指标测试',
      createdAt: '2026-12-20T00:00:00.000Z',
      updatedAt: '2026-12-20T00:00:00.000Z',
    },
    global: { tickRate, mode: 'realtime' },
    blocks,
    connections,
    components: [],
    testbench,
    ...extra,
  }
}

function constant(id: string, value: number) {
  return {
    id,
    type: 'constant',
    name: id,
    position: { x: 0, y: 0 },
    params: { value },
    constexpr: true,
  }
}

function gain(id: string, k: number) {
  return {
    id,
    type: 'gain',
    name: id,
    position: { x: 200, y: 0 },
    params: { k },
  }
}

function evaluate(raw: Record<string, unknown>) {
  const decoded = hydrateBuiltinProject(decodeProject(JSON.stringify(raw)))
  return evaluateProject(decoded, decoded.testbench!)
}

describe('安全表达式求值器', () => {
  it('支持优先级、幂运算、广播与聚合函数', () => {
    const x = Float64Array.from([1, 2, 3, 4])
    const variables = new Map([['x', x]])
    expect(evaluateSeriesExpression('2 + 3 * 4', variables)).toBe(14)
    expect(evaluateSeriesExpression('(2 + 3) * 4', variables)).toBe(20)
    expect(evaluateSeriesExpression('2^3^2', variables)).toBe(512)
    expect(evaluateSeriesExpression('mean(x)', variables)).toBe(2.5)
    expect(evaluateSeriesExpression('rms(x * 2)', variables)).toBeCloseTo(
      Math.sqrt((4 + 16 + 36 + 64) / 4),
      6,
    )
    expect(evaluateSeriesExpression('final(x) - first(x)', variables)).toBe(3)
    expect(evaluateSeriesExpression('mean(clamp(x, 2, 3))', variables)).toBe(2.5)
    expect(evaluateSeriesExpression('min(2, 5) + max(1, 3)', variables)).toBe(5)
    expect(evaluateSeriesExpression('max(x) - min(x)', variables)).toBe(3)
    expect(evaluateSeriesExpression('acRms(x)', variables)).toBeCloseTo(Math.sqrt(7.5 - 6.25), 6)
  })

  it('拒绝未知变量、未知函数与未聚合序列', () => {
    const variables = new Map([['x', Float64Array.from([1, 2])]])
    expect(() => evaluateSeriesExpression('missing + 1', variables)).toThrow(ExpressionError)
    expect(() => evaluateSeriesExpression('foo(x)', variables)).toThrow(/未知函数/)
    expect(() => evaluateSeriesExpression('x * 2', variables)).toThrow(/标量/)
    expect(() => evaluateSeriesExpression('mean(x, 2)', variables)).toThrow(/参数/)
    expect(() => evaluateSeriesExpression('mean(x) +', variables)).toThrow(ExpressionError)
    expect(() => evaluateSeriesExpression('__import__("fs")', variables)).toThrow(
      /不支持的字符|未知/,
    )
  })
})

describe('expression 指标', () => {
  it('支持 vars 与顶层 signals 别名计算效率', () => {
    const raw = project(
      [sineBlock('vin', 10), sineBlock('iin', 2), sineBlock('vout', 9), sineBlock('iout', 2)],
      [],
      {
        seconds: 0.1,
        metrics: [
          {
            id: 'eff-alias',
            type: 'expression',
            expr: 'mean(vout*iout) / mean(vin*iin)',
            window: { lastCycles: 2, fundamentalHz: 50 },
            min: 0.88,
            max: 0.92,
          },
          {
            id: 'eff-vars',
            type: 'expression',
            expr: 'mean(vo*io) / mean(vi*ii)',
            vars: { vi: 'vin.y', ii: 'iin.y', vo: 'vout.y', io: 'iout.y' },
            window: { lastSeconds: 0.04 },
            min: 0.88,
            max: 0.92,
          },
          {
            id: 'scalar-math',
            type: 'expression',
            expr: 'abs(-2) + sqrt(9)',
            min: 5,
            max: 5,
          },
        ],
      },
      {
        signals: { vin: 'vin.y', iin: 'iin.y', vout: 'vout.y', iout: 'iout.y' },
      },
      20000,
    )
    const result = evaluate(raw)
    expect(result.passed).toBe(true)
    const metrics = Object.fromEntries(
      result.scenarios[0].metrics.map((metric) => [metric.id, metric]),
    )
    expect(metrics['eff-alias'].value).toBeCloseTo(0.9, 2)
    expect(metrics['eff-alias'].details).toMatchObject({
      expression: 'mean(vout*iout) / mean(vin*iin)',
      variables: { vout: 'vout.y' },
    })
    expect(metrics['eff-vars'].value).toBeCloseTo(0.9, 2)
    expect(metrics['scalar-math'].value).toBe(5)
  })

  it('表达式错误属于 config 失败', () => {
    const raw = project([sineBlock('src')], [], {
      seconds: 0.02,
      metrics: [{ id: 'bad-expr', type: 'expression', expr: 'unknown * 2' }],
    })
    const decoded = hydrateBuiltinProject(decodeProject(JSON.stringify(raw)))
    const result = evaluateProject(decoded, decoded.testbench!)
    expect(result.passed).toBe(false)
    expect(result.failureKind).toBe('config')
    expect(result.scenarios[0].errorKind).toBe('config')
    expect(result.scenarios[0].error).toContain('表达式错误')
    expect(result.scenarios[0].error).toContain('unknown')
  })
})

describe('跨工况指标', () => {
  it('scenarioDifference / scenarioRatio / scenarioErrorPercent 计算与计分', () => {
    const raw = project(
      [constant('src', 2), gain('gain', 3)],
      [{ id: 'c1', from: { blockId: 'src', port: 'v' }, to: { blockId: 'gain', port: 'u' } }],
      {
        seconds: 0.005,
        scenarios: [
          { id: 'low', params: { gain: { k: 2 } } },
          { id: 'high', params: { gain: { k: 4 } } },
        ],
        metrics: [
          {
            id: 'distinct',
            type: 'scenarioDifference',
            scenarioA: 'high',
            scenarioB: 'low',
            signal: 'gain.y',
            aggregate: 'final',
            min: 4,
            max: 4,
          },
          {
            id: 'ratio',
            type: 'scenarioRatio',
            scenarioA: 'high',
            scenarioB: 'low',
            signal: 'gain.y',
            aggregate: 'final',
            min: 1.99,
            max: 2.01,
          },
          {
            id: 'reg',
            type: 'scenarioErrorPercent',
            scenarioA: 'high',
            scenarioB: 'low',
            signal: 'gain.y',
            aggregate: 'final',
            relativeTo: 'B',
            max: 50,
            weight: 2,
          },
          {
            id: 'reg-a',
            type: 'scenarioErrorPercent',
            scenarioA: 'high',
            scenarioB: 'low',
            signal: 'gain.y',
            aggregate: 'final',
            relativeTo: 'A',
            min: 50,
            max: 50,
          },
        ],
      },
    )
    const result = evaluate(raw)
    expect(result.passed).toBe(false)
    expect(result.failureKind).toBe('metric')
    // 通过权重：distinct 1 + ratio 1 + reg-a 1 = 3；总权重 1+1+2+1=5 -> 60
    expect(result.score).toBe(60)
    expect(result.crossMetrics).toHaveLength(4)
    const cross = Object.fromEntries(result.crossMetrics.map((metric) => [metric.id, metric]))
    expect(cross.distinct).toMatchObject({
      value: 4,
      valueA: 8,
      valueB: 4,
      passed: true,
      scenarioA: 'high',
      scenarioB: 'low',
    })
    expect(cross.ratio.value).toBeCloseTo(2, 6)
    expect(cross.reg).toMatchObject({ value: 100, passed: false, excess: 50 })
    expect(cross['reg-a'].value).toBeCloseTo(50, 6)
    expect(result.violations).toEqual([
      expect.objectContaining({
        metricId: 'reg',
        limit: 'max',
        bound: 50,
        scenarioA: 'high',
        scenarioB: 'low',
      }),
    ])
    // 跨工况指标不重复出现在各工况的 metrics 中
    expect(result.scenarios[0].metrics).toEqual([])
  })

  it('schema 校验跨工况场景引用与聚合配置', () => {
    expect(
      testbenchSchema.safeParse({
        scenarios: [{ id: 'a' }, { id: 'b' }],
        metrics: [
          {
            type: 'scenarioDifference',
            scenarioA: 'a',
            scenarioB: 'a',
            signal: 'gain.y',
          },
        ],
      }).success,
    ).toBe(false)
    expect(
      testbenchSchema.safeParse({
        scenarios: [{ id: 'a' }],
        metrics: [
          {
            type: 'scenarioRatio',
            scenarioA: 'a',
            scenarioB: 'missing',
            signal: 'gain.y',
          },
        ],
      }).success,
    ).toBe(false)
    expect(
      testbenchSchema.safeParse({
        scenarios: [{ id: 'a' }, { id: 'b' }],
        metrics: [
          {
            type: 'scenarioDifference',
            scenarioA: 'a',
            scenarioB: 'b',
          },
        ],
      }).success,
    ).toBe(false)
    expect(
      testbenchSchema.safeParse({
        metrics: [{ type: 'scenarioDifference', signal: 'gain.y' }],
      }).success,
    ).toBe(false)
  })
})

describe('保护 / 事件类指标', () => {
  it('tripTime 与 tripPeak 包含触发采样', () => {
    const raw = project(
      [constant('src', 0), gain('cur', 1)],
      [{ id: 'c1', from: { blockId: 'src', port: 'v' }, to: { blockId: 'cur', port: 'u' } }],
      {
        seconds: 0.006,
        events: [{ id: 'fault', at: { tick: 2 }, actions: [{ path: 'src.value', value: 5 }] }],
        metrics: [
          {
            id: 'trip',
            type: 'tripTime',
            signal: 'cur.y',
            edge: 'rising',
            level: 3,
            min: 0.0024,
            max: 0.0028,
          },
          {
            id: 'peak',
            type: 'tripPeak',
            signal: 'cur.y',
            tripSignal: 'cur.y',
            edge: 'rising',
            level: 3,
            min: 5,
            max: 5,
          },
        ],
      },
    )
    const result = evaluate(raw)
    expect(result.passed).toBe(true)
    const metrics = Object.fromEntries(
      result.scenarios[0].metrics.map((metric) => [metric.id, metric]),
    )
    expect(metrics.trip.value).toBeCloseTo(0.0026, 4)
    expect(metrics.trip.details).toMatchObject({ edge: 'rising', level: 3 })
    expect(metrics.peak).toMatchObject({ value: 5, passed: true })
  })

  it('recoveryTime 从触发时刻计算恢复到误差带的时间', () => {
    const raw = project(
      [constant('src', 0), gain('out', 1)],
      [{ id: 'c1', from: { blockId: 'src', port: 'v' }, to: { blockId: 'out', port: 'u' } }],
      {
        seconds: 0.01,
        events: [
          { id: 'rise', at: { tick: 2 }, actions: [{ path: 'src.value', value: 5 }] },
          { id: 'settle', at: { tick: 5 }, actions: [{ path: 'src.value', value: 3 }] },
        ],
        metrics: [
          {
            id: 'recover',
            type: 'recoveryTime',
            signal: 'out.y',
            reference: 3,
            tolerance: 0.1,
            trigger: { signal: 'out.y', edge: 'rising', level: 3 },
            min: 0.003,
            max: 0.004,
          },
        ],
      },
    )
    const result = evaluate(raw)
    expect(result.passed).toBe(true)
    const metric = result.scenarios[0].metrics[0]
    expect(metric.value).toBeCloseTo(0.0034, 3)
    expect(metric.details).toMatchObject({ target: 3, band: 0.1 })
  })
})
