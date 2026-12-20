import { z } from 'zod'

const finiteNumber = z.number().refine(Number.isFinite, { message: '必须是有限数值' })
const nonNegativeNumber = finiteNumber.refine((value) => value >= 0, {
  message: '不能小于 0',
})
const nonNegativeInt = z.number().int().min(0)
const positiveInt = z.number().int().min(1)

export const eventActionSchema = z.object({
  path: z.string().min(1).max(240),
  value: z.unknown(),
})

export const eventAtSchema = z
  .object({
    tick: nonNegativeInt.optional(),
    seconds: nonNegativeNumber.optional(),
  })
  .superRefine((at, ctx) => {
    const count = Number(at.tick !== undefined) + Number(at.seconds !== undefined)
    if (count !== 1) {
      ctx.addIssue({
        code: 'custom',
        message: 'at 必须且只能指定 tick 或 seconds 之一',
      })
    }
  })

export const eventWhenSchema = z.object({
  signal: z.string().min(1).max(240),
  op: z.enum(['>', '>=', '<', '<=', '==', '!=']),
  level: finiteNumber,
  forTicks: positiveInt.optional(),
})

export const eventAfterSchema = z
  .object({
    event: z.string().min(1).max(120),
    delayTicks: nonNegativeInt.optional(),
    delaySeconds: nonNegativeNumber.optional(),
  })
  .superRefine((after, ctx) => {
    if (after.delayTicks !== undefined && after.delaySeconds !== undefined) {
      ctx.addIssue({
        code: 'custom',
        message: 'after 的 delayTicks 与 delaySeconds 只能二选一',
      })
    }
  })

export const simulationEventSchema = z
  .object({
    id: z.string().min(1).max(120).optional(),
    comment: z.string().max(1000).optional(),
    at: eventAtSchema.optional(),
    when: eventWhenSchema.optional(),
    after: eventAfterSchema.optional(),
    actions: z.array(eventActionSchema).min(1).max(50),
    once: z.boolean().optional(),
  })
  .superRefine((event, ctx) => {
    const triggers =
      Number(event.at !== undefined) +
      Number(event.when !== undefined) +
      Number(event.after !== undefined)
    if (triggers !== 1) {
      ctx.addIssue({
        code: 'custom',
        message: '事件必须且只能在 at / when / after 中选择一种触发器',
      })
    }
  })

export function validateUniqueEventIds(
  events: Array<{ id?: string }> | undefined,
  path: Array<string | number>,
  ctx: {
    addIssue: (issue: { code: 'custom'; path: Array<string | number>; message: string }) => void
  },
  existing?: Set<string>,
): void {
  const seen = new Set<string>(existing)
  events?.forEach((event, index) => {
    if (!event.id) {
      return
    }
    if (seen.has(event.id)) {
      ctx.addIssue({
        code: 'custom',
        path: [...path, index, 'id'],
        message: `事件 id 重复：${event.id}`,
      })
    }
    seen.add(event.id)
  })
}

export const eventScheduleSchema = z
  .object({
    events: z.array(simulationEventSchema).max(500),
  })
  .superRefine((schedule, ctx) => {
    validateUniqueEventIds(schedule.events, ['events'], ctx)
  })

export type EventAction = z.infer<typeof eventActionSchema>
export type EventAt = z.infer<typeof eventAtSchema>
export type EventWhen = z.infer<typeof eventWhenSchema>
export type EventAfter = z.infer<typeof eventAfterSchema>
export type SimulationEvent = z.infer<typeof simulationEventSchema>
export type EventSchedule = z.infer<typeof eventScheduleSchema>
