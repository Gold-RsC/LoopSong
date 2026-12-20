import { describe, expect, it } from 'vitest'
import { hydrateBuiltinProject } from '../../src/components/hydrate'
import { evaluateProject } from '../../src/engine/testbench'
import { decodeProject } from '../../src/schema/project'
import { testbenchSchema } from '../../src/schema/testbench'

function baseProject(
  blocks: unknown[],
  connections: unknown[],
  testbench: Record<string, unknown>,
  extra: Record<string, unknown> = {},
  tickRate = 1000,
): Record<string, unknown> {
  return {
    version: 1,
    meta: {
      name: '扩展功能测试',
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

function integrator(id: string, initial = 0) {
  return {
    id,
    type: 'integrator',
    name: id,
    position: { x: 200, y: 0 },
    params: { initial },
  }
}

function evaluate(raw: Record<string, unknown>) {
  const decoded = hydrateBuiltinProject(decodeProject(JSON.stringify(raw)))
  return evaluateProject(decoded, decoded.testbench!)
}

function rampProject(testbench: Record<string, unknown>) {
  return baseProject(
    [constant('src', 1), integrator('i')],
    [{ id: 'c1', from: { blockId: 'src', port: 'v' }, to: { blockId: 'i', port: 'u' } }],
    testbench,
  )
}

describe('场景级指标 scenario.metrics', () => {
  it('允许各工况使用各自指标，缺省回退全局，跨工况指标仍全局评估', () => {
    const raw = baseProject(
      [constant('src', 2), gain('gain', 3)],
      [{ id: 'c1', from: { blockId: 'src', port: 'v' }, to: { blockId: 'gain', port: 'u' } }],
      {
        seconds: 0.005,
        metrics: [
          {
            id: 'diff',
            type: 'scenarioDifference',
            scenarioA: 'high',
            scenarioB: 'low',
            signal: 'gain.y',
            aggregate: 'final',
            min: 4,
            max: 4,
          },
        ],
        scenarios: [
          {
            id: 'low',
            overrides: { 'gain.k': 2 },
            metrics: [{ id: 'low_v', type: 'final', signal: 'gain.y', min: 4, max: 4 }],
          },
          {
            id: 'high',
            overrides: { 'gain.k': 4 },
            metrics: [{ id: 'high_v', type: 'final', signal: 'gain.y', min: 8, max: 8 }],
          },
          {
            id: 'fallback',
            metrics: [{ id: 'fallback_v', type: 'final', signal: 'gain.y', min: 6, max: 6 }],
          },
        ],
      },
    )
    // 第三个工况也定义了 metrics；再验证一个缺少 metrics 的工况回退到全局单工况指标
    const withGlobalSingle = baseProject(
      [constant('src', 2), gain('gain', 3)],
      [{ id: 'c1', from: { blockId: 'src', port: 'v' }, to: { blockId: 'gain', port: 'u' } }],
      {
        seconds: 0.005,
        metrics: [
          { id: 'global_v', type: 'final', signal: 'gain.y', min: 6, max: 6 },
          {
            id: 'diff',
            type: 'scenarioDifference',
            scenarioA: 'high',
            scenarioB: 'low',
            signal: 'gain.y',
            aggregate: 'final',
            min: 4,
            max: 4,
          },
        ],
        scenarios: [
          {
            id: 'low',
            overrides: { 'gain.k': 2 },
            metrics: [{ id: 'low_v', type: 'final', signal: 'gain.y', min: 4, max: 4 }],
          },
          {
            id: 'high',
            overrides: { 'gain.k': 4 },
            metrics: [{ id: 'high_v', type: 'final', signal: 'gain.y', min: 8, max: 8 }],
          },
          { id: 'fallback' },
          { id: 'fallback2' },
        ],
      },
    )
    const result = evaluate(withGlobalSingle)
    expect(result.passed).toBe(true)
    expect(result.score).toBe(100)
    const byScenario = Object.fromEntries(
      result.scenarios.map((scenario) => [scenario.id, scenario]),
    )
    expect(byScenario.low.metrics.map((metric) => metric.id)).toEqual(['low_v'])
    expect(byScenario.high.metrics.map((metric) => metric.id)).toEqual(['high_v'])
    expect(byScenario.fallback.metrics.map((metric) => metric.id)).toEqual(['global_v'])
    expect(byScenario.fallback2.metrics.map((metric) => metric.id)).toEqual(['global_v'])
    expect(result.crossMetrics[0]).toMatchObject({ id: 'diff', value: 4, passed: true })

    // 全局 metrics 为空且所有工况都提供 metrics
    const noGlobal = baseProject(
      [constant('src', 2), gain('gain', 3)],
      [{ id: 'c1', from: { blockId: 'src', port: 'v' }, to: { blockId: 'gain', port: 'u' } }],
      {
        seconds: 0.005,
        scenarios: [
          {
            id: 'low',
            overrides: { 'gain.k': 2 },
            metrics: [{ id: 'low_v', type: 'final', signal: 'gain.y', min: 4, max: 4 }],
          },
          {
            id: 'high',
            overrides: { 'gain.k': 4 },
            metrics: [{ id: 'high_v', type: 'final', signal: 'gain.y', min: 8, max: 8 }],
          },
        ],
      },
    )
    expect(evaluate(noGlobal).passed).toBe(true)
    expect(raw).toBeDefined()

    const invalidCross = testbenchSchema.safeParse({
      scenarios: [
        {
          id: 'a',
          metrics: [
            {
              type: 'scenarioDifference',
              scenarioA: 'a',
              scenarioB: 'b',
              signal: 'gain.y',
            },
          ],
        },
        { id: 'b', metrics: [{ type: 'final', signal: 'gain.y' }] },
      ],
    })
    expect(invalidCross.success).toBe(false)
    if (!invalidCross.success) {
      expect(invalidCross.error.issues.map((issue) => issue.message).join('；')).toContain(
        '不能包含跨工况指标',
      )
    }
    const missingMetrics = testbenchSchema.safeParse({
      scenarios: [{ id: 'a' }],
    })
    expect(missingMetrics.success).toBe(false)
    const empty = testbenchSchema.safeParse({ metrics: [] })
    expect(empty.success).toBe(false)
    const duplicate = testbenchSchema.safeParse({
      scenarios: [
        {
          id: 'a',
          metrics: [
            { id: 'x', type: 'final', signal: 'gain.y' },
            { id: 'x', type: 'first', signal: 'gain.y' },
          ],
        },
      ],
    })
    expect(duplicate.success).toBe(false)
  })
})

describe('metricsDefaults.window', () => {
  it('未写 window 的指标继承默认窗口，显式 window 覆盖默认值', () => {
    const result = evaluate(
      rampProject({
        seconds: 0.05,
        metricsDefaults: { window: { fromSeconds: 0, toSeconds: 0.01 } },
        metrics: [
          { id: 'inherited', type: 'final', signal: 'i.y' },
          {
            id: 'explicit',
            type: 'final',
            signal: 'i.y',
            window: { fromSeconds: 0, toSeconds: 0.05 },
          },
        ],
      }),
    )
    expect(result.warnings).toEqual([])
    const metrics = Object.fromEntries(
      result.scenarios[0].metrics.map((metric) => [metric.id, metric]),
    )
    expect(metrics.inherited.value).toBeCloseTo(0.01, 6)
    expect(metrics.explicit.value).toBeCloseTo(0.05, 6)
  })
})

describe('窗口越界诊断与事件触发窗口', () => {
  it('窗口超出运行时长时给出明确 note 与 warnings', () => {
    const result = evaluate(
      rampProject({
        seconds: 0.05,
        metrics: [
          {
            id: 'late',
            type: 'final',
            signal: 'i.y',
            window: { fromSeconds: 0.1 },
          },
          {
            id: 'truncated',
            type: 'final',
            signal: 'i.y',
            window: { toSeconds: 0.1 },
          },
        ],
      }),
    )
    const metrics = Object.fromEntries(
      result.scenarios[0].metrics.map((metric) => [metric.id, metric]),
    )
    expect(metrics.late.value).toBeNull()
    expect(metrics.late.note).toContain('超出运行时长')
    expect(metrics.truncated.value).toBeCloseTo(0.05, 6)
    expect(metrics.truncated.note).toContain('截断')
    expect(result.warnings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ scenarioId: 'default', metricId: 'late' }),
        expect.objectContaining({ scenarioId: 'default', metricId: 'truncated' }),
      ]),
    )
    expect(result.warnings[0].message).toContain('超出运行时长')
  })

  it('window.triggerOn.event 从事件生效时刻开窗，并校验事件存在性', () => {
    const raw = baseProject([constant('src', 1)], [], {
      seconds: 0.05,
      events: [
        {
          id: 'step',
          at: { seconds: 0.02 },
          actions: [{ path: 'src.value', value: 5 }],
        },
      ],
      metrics: [
        {
          id: 'after_step',
          type: 'final',
          signal: 'src.v',
          window: {
            triggerOn: { event: 'step' },
            offsetSeconds: 0.005,
            durationSeconds: 0.02,
          },
          min: 5,
          max: 5,
        },
      ],
    })
    const result = evaluate(raw)
    const metric = result.scenarios[0].metrics[0]
    expect(metric.passed).toBe(true)
    expect(metric.value).toBe(5)
    expect(result.warnings).toEqual([])
    expect((metric.details?.effectiveWindow as { fromSeconds: number }).fromSeconds).toBeCloseTo(
      0.025,
      6,
    )

    const neverResult = evaluate(
      baseProject([constant('src', 1)], [], {
        seconds: 0.02,
        events: [
          {
            id: 'never',
            when: { signal: 'src.v', op: '>', level: 100 },
            actions: [{ path: 'src.value', value: 5 }],
          },
        ],
        metrics: [
          {
            id: 'never_fired',
            type: 'final',
            signal: 'src.v',
            window: { triggerOn: { event: 'never' } },
          },
        ],
      }),
    )
    const neverMetric = neverResult.scenarios[0].metrics[0]
    expect(neverMetric.value).toBeNull()
    expect(neverMetric.note).toContain('未触发')

    const unknownResult = evaluate(
      baseProject([constant('src', 1)], [], {
        seconds: 0.01,
        metrics: [
          {
            id: 'missing_event',
            type: 'final',
            signal: 'src.v',
            window: { triggerOn: { event: 'missing' } },
          },
        ],
      }),
    )
    expect(unknownResult.failureKind).toBe('config')
    expect(unknownResult.errors[0].message).toContain('不存在的事件 missing')
  })
})

describe('初始条件与权重 0 硬约束', () => {
  it('scenario.overrides 可设置积分器初始状态', () => {
    const result = evaluate(
      baseProject(
        [constant('src', 0), integrator('i')],
        [{ id: 'c1', from: { blockId: 'src', port: 'v' }, to: { blockId: 'i', port: 'u' } }],
        {
          seconds: 0.005,
          scenarios: [
            {
              id: 'initial',
              overrides: { 'i.initial': 2 },
              metrics: [{ id: 'y', type: 'final', signal: 'i.y', min: 2, max: 2 }],
            },
          ],
        },
      ),
    )
    expect(result.passed).toBe(true)
    expect(result.scenarios[0].metrics[0].value).toBe(2)
  })

  it('weight: 0 指标作为硬约束仍决定 passed，但不计入得分权重', () => {
    const result = evaluate(
      baseProject(
        [constant('src', 2), gain('gain', 3)],
        [{ id: 'c1', from: { blockId: 'src', port: 'v' }, to: { blockId: 'gain', port: 'u' } }],
        {
          seconds: 0.005,
          metrics: [
            { id: 'hard', type: 'final', signal: 'gain.y', max: 5, weight: 0 },
            { id: 'objective', type: 'final', signal: 'gain.y', min: 6, max: 6, weight: 1 },
          ],
        },
      ),
    )
    expect(result.passed).toBe(false)
    expect(result.failureKind).toBe('metric')
    expect(result.score).toBe(100)
    expect(result.violations).toHaveLength(1)
    expect(result.violations[0]).toMatchObject({ metricId: 'hard', bound: 5 })

    const passed = evaluate(
      baseProject(
        [constant('src', 2), gain('gain', 3)],
        [{ id: 'c1', from: { blockId: 'src', port: 'v' }, to: { blockId: 'gain', port: 'u' } }],
        {
          seconds: 0.005,
          metrics: [
            { id: 'hard', type: 'final', signal: 'gain.y', max: 10, weight: 0 },
            { id: 'objective', type: 'final', signal: 'gain.y', min: 6, max: 6, weight: 1 },
          ],
        },
      ),
    )
    expect(passed.passed).toBe(true)
    expect(passed.score).toBe(100)
  })
})
