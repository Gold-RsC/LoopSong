import { z } from 'zod'
import { simulationEventSchema } from './events'

const finiteNumber = z.number().refine(Number.isFinite, { message: '必须是有限数值' })
const positiveNumber = finiteNumber.refine((value) => value > 0, { message: '必须大于 0' })
const nonNegativeNumber = finiteNumber.refine((value) => value >= 0, { message: '不能小于 0' })

export const testbenchMetricTypes = [
  'first',
  'final',
  'min',
  'max',
  'peakToPeak',
  'absoluteMax',
  'mean',
  'rms',
  'acRms',
  'thd',
  'frequencyHz',
  'period',
  'phaseDifferenceDeg',
  'power',
  'powerFactor',
  'efficiency',
  'harmonicContent',
  'harmonicFrequency',
  'rmsRatio',
  'expression',
  'scenarioDifference',
  'scenarioRatio',
  'scenarioErrorPercent',
  'tripTime',
  'tripPeak',
  'recoveryTime',
  'rmsError',
  'maxAbsError',
  'meanError',
  'steadyStateError',
  'overshoot',
  'riseTime',
  'settlingTime',
] as const

export type TestbenchMetricType = (typeof testbenchMetricTypes)[number]

/** 需要 reference 的指标类型（误差 / 阶跃 / 相位 / RMS 比例）。 */
export const referenceMetricTypes = new Set<TestbenchMetricType>([
  'rmsError',
  'maxAbsError',
  'meanError',
  'steadyStateError',
  'overshoot',
  'riseTime',
  'settlingTime',
  'phaseDifferenceDeg',
  'rmsRatio',
  'recoveryTime',
])

export const crossScenarioMetricTypes = new Set<TestbenchMetricType>([
  'scenarioDifference',
  'scenarioRatio',
  'scenarioErrorPercent',
])

export const crossAggregateSchema = z.enum([
  'final',
  'mean',
  'rms',
  'min',
  'max',
  'peakToPeak',
  'absoluteMax',
  'first',
])

/** reference 必须是参考信号（不能是数值常量）的指标类型。 */
export const signalReferenceMetricTypes = new Set<TestbenchMetricType>([
  'phaseDifferenceDeg',
  'rmsRatio',
])

export const testbenchSignalTriggerSchema = z.object({
  signal: z.string().min(1).max(200),
  edge: z.enum(['rising', 'falling']).optional(),
  level: finiteNumber.optional(),
})

export const testbenchTriggerOnSchema = z
  .object({
    signal: z.string().min(1).max(200).optional(),
    edge: z.enum(['rising', 'falling']).optional(),
    level: finiteNumber.optional(),
    event: z.string().min(1).max(120).optional(),
  })
  .superRefine((trigger, ctx) => {
    const triggerSources = Number(trigger.signal !== undefined) + Number(trigger.event !== undefined)
    if (triggerSources !== 1) {
      ctx.addIssue({
        code: 'custom',
        message: 'window.triggerOn 需要 signal 或 event 之一（二选一）',
      })
    }
    if (trigger.event !== undefined && (trigger.edge !== undefined || trigger.level !== undefined)) {
      ctx.addIssue({
        code: 'custom',
        message: 'window.triggerOn.event 不能与 edge / level 同时使用',
      })
    }
  })

export const testbenchWindowSchema = z
  .object({
    fromSeconds: nonNegativeNumber.optional(),
    toSeconds: nonNegativeNumber.optional(),
    lastSeconds: positiveNumber.optional(),
    lastCycles: positiveNumber.optional(),
    fundamentalHz: positiveNumber.optional(),
    triggerOn: testbenchTriggerOnSchema.optional(),
    offsetSeconds: nonNegativeNumber.optional(),
    durationSeconds: positiveNumber.optional(),
  })
  .superRefine((window, ctx) => {
    if (
      window.fromSeconds !== undefined &&
      window.toSeconds !== undefined &&
      window.toSeconds <= window.fromSeconds
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['toSeconds'],
        message: 'window.toSeconds 必须大于 fromSeconds',
      })
    }
    const modes = [
      window.fromSeconds !== undefined || window.toSeconds !== undefined,
      window.lastSeconds !== undefined,
      window.lastCycles !== undefined,
      window.triggerOn !== undefined,
    ].filter(Boolean).length
    if (modes > 1) {
      ctx.addIssue({
        code: 'custom',
        message: 'window 的 from/to、lastSeconds、lastCycles、triggerOn 只能选择一种时间窗口方式',
      })
    }
    if (
      window.triggerOn === undefined &&
      (window.offsetSeconds !== undefined || window.durationSeconds !== undefined)
    ) {
      ctx.addIssue({
        code: 'custom',
        message: 'window.offsetSeconds / durationSeconds 只能与 triggerOn 一起使用',
      })
    }
  })

export const testbenchMetricSchema = z
  .object({
    id: z.string().min(1).max(120).optional(),
    type: z.enum(testbenchMetricTypes),
    signal: z.string().min(1).max(200).optional(),
    reference: z.union([finiteNumber, z.string().min(1).max(200)]).optional(),
    expr: z.string().min(1).max(2000).optional(),
    vars: z.record(z.string(), z.string().min(1).max(200)).optional(),
    scenarioA: z.string().min(1).max(120).optional(),
    scenarioB: z.string().min(1).max(120).optional(),
    signalA: z.string().min(1).max(200).optional(),
    signalB: z.string().min(1).max(200).optional(),
    aggregate: crossAggregateSchema.optional(),
    relativeTo: z.enum(['A', 'B']).optional(),
    tripSignal: z.string().min(1).max(200).optional(),
    edge: z.enum(['rising', 'falling']).optional(),
    level: finiteNumber.optional(),
    trigger: testbenchSignalTriggerSchema.optional(),
    absolute: z.boolean().optional(),
    voltage: z.string().min(1).max(200).optional(),
    current: z.string().min(1).max(200).optional(),
    input: z
      .object({
        voltage: z.string().min(1).max(200),
        current: z.string().min(1).max(200),
      })
      .optional(),
    output: z
      .object({
        voltage: z.string().min(1).max(200),
        current: z.string().min(1).max(200),
      })
      .optional(),
    fundamentalHz: positiveNumber.optional(),
    order: z.number().int().min(2).max(128).optional(),
    minOrder: z.number().int().min(2).max(128).optional(),
    maxOrder: z.number().int().min(1).max(64).optional(),
    alignToCycles: z.boolean().optional(),
    tolerance: positiveNumber.optional(),
    tolerancePercent: positiveNumber.optional(),
    initial: finiteNumber.optional(),
    window: testbenchWindowSchema.optional(),
    unit: z.string().max(40).optional(),
    weight: nonNegativeNumber.optional(),
    min: finiteNumber.optional(),
    max: finiteNumber.optional(),
  })
  .superRefine((metric, ctx) => {
    if (metric.type === 'expression') {
      if (metric.expr === undefined) {
        ctx.addIssue({
          code: 'custom',
          path: ['expr'],
          message: '指标 expression 需要 expr（安全表达式）',
        })
      }
    } else if (crossScenarioMetricTypes.has(metric.type)) {
      if (metric.scenarioA === undefined || metric.scenarioB === undefined) {
        ctx.addIssue({
          code: 'custom',
          path: ['scenarioA'],
          message: `指标 ${metric.type} 需要 scenarioA 与 scenarioB`,
        })
      } else if (metric.scenarioA === metric.scenarioB) {
        ctx.addIssue({
          code: 'custom',
          path: ['scenarioB'],
          message: `指标 ${metric.type} 的 scenarioA 与 scenarioB 不能相同`,
        })
      }
      if (
        metric.signal === undefined &&
        (metric.signalA === undefined || metric.signalB === undefined)
      ) {
        ctx.addIssue({
          code: 'custom',
          path: ['signal'],
          message: `指标 ${metric.type} 需要 signal，或同时提供 signalA 与 signalB`,
        })
      }
    } else if (metric.signal === undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['signal'],
        message: `指标 ${metric.type} 需要 signal`,
      })
    }
    if (metric.type === 'tripPeak' && metric.tripSignal === undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['tripSignal'],
        message: '指标 tripPeak 需要 tripSignal（保护 / 触发信号）',
      })
    }
    if (referenceMetricTypes.has(metric.type) && metric.reference === undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['reference'],
        message: `指标 ${metric.type} 需要 reference（目标数值或参考信号）`,
      })
    }
    if (signalReferenceMetricTypes.has(metric.type) && typeof metric.reference !== 'string') {
      ctx.addIssue({
        code: 'custom',
        path: ['reference'],
        message: `指标 ${metric.type} 的 reference 必须是参考信号 blockId.port 或别名`,
      })
    }
    if (
      ['thd', 'harmonicContent', 'harmonicFrequency'].includes(metric.type) &&
      metric.fundamentalHz === undefined
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['fundamentalHz'],
        message: `指标 ${metric.type} 需要 fundamentalHz（基波频率，单位 Hz）`,
      })
    }
    if (metric.type === 'harmonicContent' && metric.order === undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['order'],
        message: '指标 harmonicContent 需要 order（谐波次数，>= 2）',
      })
    }
    if (
      (metric.type === 'power' || metric.type === 'powerFactor') &&
      (metric.voltage === undefined || metric.current === undefined)
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['voltage'],
        message: `指标 ${metric.type} 需要 voltage 与 current 信号`,
      })
    }
    if (
      metric.type === 'efficiency' &&
      (metric.input === undefined || metric.output === undefined)
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['input'],
        message: '指标 efficiency 需要 input 与 output（各含 voltage / current）',
      })
    }
    if (
      metric.minOrder !== undefined &&
      metric.maxOrder !== undefined &&
      metric.minOrder > metric.maxOrder
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['minOrder'],
        message: 'minOrder 不能大于 maxOrder',
      })
    }
    if (metric.min !== undefined && metric.max !== undefined && metric.min > metric.max) {
      ctx.addIssue({
        code: 'custom',
        path: ['min'],
        message: '指标 min 不能大于 max',
      })
    }
  })

export const testbenchScenarioSchema = z
  .object({
    id: z.string().min(1).max(120),
    name: z.string().min(1).max(120).optional(),
    seconds: positiveNumber.optional(),
    ticks: z.number().int().positive().optional(),
    /** 工况参数覆盖：blockId -> { paramId: value }。 */
    params: z.record(z.string(), z.record(z.string(), z.unknown())).optional(),
    /** 工况输入设定值覆盖：blockId -> { portId: number }。 */
    inputValues: z.record(z.string(), z.record(z.string(), finiteNumber)).optional(),
    /** 工况函数实例 initArgs 覆盖：instanceId -> { paramId: value }。 */
    functionInstances: z.record(z.string(), z.record(z.string(), z.unknown())).optional(),
    /** 工况内的统一参数覆盖：path -> value（路径语法与 --set 相同）。 */
    overrides: z.record(z.string(), z.unknown()).optional(),
    /** 工况事件时间轴（与 CLI --events 使用同一 schema）。 */
    events: z.array(simulationEventSchema).max(200).optional(),
    /** 工况专属单工况指标；存在时整体替代 testbench.metrics 中的单工况指标。 */
    metrics: z.array(testbenchMetricSchema).min(1).max(200).optional(),
  })
  .superRefine((scenario, ctx) => {
    if (scenario.seconds !== undefined && scenario.ticks !== undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['seconds'],
        message: `工况 ${scenario.id} 的 seconds 与 ticks 只能二选一`,
      })
    }
    const seenIds = new Set<string>()
    scenario.metrics?.forEach((metric, index) => {
      if (crossScenarioMetricTypes.has(metric.type)) {
        ctx.addIssue({
          code: 'custom',
          path: ['metrics', index, 'type'],
          message: `工况 ${scenario.id} 的 metrics 不能包含跨工况指标 ${metric.type}（请定义在 testbench.metrics）`,
        })
      }
      if (metric.id) {
        if (seenIds.has(metric.id)) {
          ctx.addIssue({
            code: 'custom',
            path: ['metrics', index, 'id'],
            message: `工况 ${scenario.id} 的指标 id 重复：${metric.id}`,
          })
        }
        seenIds.add(metric.id)
      }
    })
  })

export const testbenchSchema = z
  .object({
    name: z.string().min(1).max(120).optional(),
    description: z.string().max(2000).optional(),
    seconds: positiveNumber.optional(),
    ticks: z.number().int().positive().optional(),
    scenarios: z.array(testbenchScenarioSchema).max(50).optional(),
    /** 所有工况共享的事件（与场景内 events 合并，按时间排序执行）。 */
    events: z.array(simulationEventSchema).max(200).optional(),
    /** 全局指标；可为空数组或省略，但必须至少存在一条有效指标（全局或各工况专属）。 */
    metrics: z.array(testbenchMetricSchema).max(200).default([]),
    /** 指标默认配置：未单独写 window 的指标继承 metricsDefaults.window。 */
    metricsDefaults: z.object({ window: testbenchWindowSchema.optional() }).optional(),
  })
  .superRefine((testbench, ctx) => {
    if (testbench.seconds !== undefined && testbench.ticks !== undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['seconds'],
        message: 'testbench.seconds 与 testbench.ticks 只能二选一',
      })
    }
    const seenScenarioIds = new Set<string>()
    testbench.scenarios?.forEach((scenario, index) => {
      if (seenScenarioIds.has(scenario.id)) {
        ctx.addIssue({
          code: 'custom',
          path: ['scenarios', index, 'id'],
          message: `工况 id 重复：${scenario.id}`,
        })
      }
      seenScenarioIds.add(scenario.id)
    })
    if (testbench.metrics.length === 0) {
      const hasScenarios = Boolean(testbench.scenarios && testbench.scenarios.length > 0)
      if (!hasScenarios) {
        ctx.addIssue({
          code: 'custom',
          path: ['metrics'],
          message: 'testbench 需要至少一条指标（metrics 或各工况 metrics）',
        })
      } else {
        testbench.scenarios?.forEach((scenario, index) => {
          if (scenario.metrics === undefined) {
            ctx.addIssue({
              code: 'custom',
              path: ['scenarios', index, 'metrics'],
              message: `工况 ${scenario.id} 未定义 metrics，且 testbench.metrics 为空`,
            })
          }
        })
      }
    }
    const seenMetricIds = new Set<string>()
    testbench.metrics.forEach((metric, index) => {
      if (!metric.id) {
        return
      }
      if (seenMetricIds.has(metric.id)) {
        ctx.addIssue({
          code: 'custom',
          path: ['metrics', index, 'id'],
          message: `指标 id 重复：${metric.id}`,
        })
      }
      seenMetricIds.add(metric.id)
    })
    const seenEventIds = new Set<string>()
    const checkEventIds = (
      events: Array<{ id?: string }> | undefined,
      path: Array<string | number>,
    ): void => {
      events?.forEach((event, index) => {
        if (!event.id) {
          return
        }
        if (seenEventIds.has(event.id)) {
          ctx.addIssue({
            code: 'custom',
            path: [...path, index, 'id'],
            message: `事件 id 重复：${event.id}`,
          })
        }
        seenEventIds.add(event.id)
      })
    }
    checkEventIds(testbench.events, ['events'])
    testbench.scenarios?.forEach((scenario, index) => {
      checkEventIds(scenario.events, ['scenarios', index, 'events'])
    })
    const scenarioIds = new Set(testbench.scenarios?.map((scenario) => scenario.id) ?? [])
    testbench.metrics.forEach((metric, index) => {
      if (!crossScenarioMetricTypes.has(metric.type)) {
        return
      }
      for (const key of ['scenarioA', 'scenarioB'] as const) {
        const scenarioId = metric[key]
        if (scenarioId !== undefined && !scenarioIds.has(scenarioId)) {
          ctx.addIssue({
            code: 'custom',
            path: ['metrics', index, key],
            message: `指标 ${metric.id ?? metric.type} 引用了不存在的工况 ${scenarioId}`,
          })
        }
      }
    })
  })

export type TestbenchWindow = z.infer<typeof testbenchWindowSchema>
export type TestbenchMetric = z.infer<typeof testbenchMetricSchema>
export type TestbenchScenario = z.infer<typeof testbenchScenarioSchema>
export type TestbenchConfig = z.infer<typeof testbenchSchema>
