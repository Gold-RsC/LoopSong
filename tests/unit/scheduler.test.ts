import { describe, expect, it } from 'vitest'
import { Scheduler } from '../../src/engine/scheduler'
import type { RuntimeBlock } from '../../src/engine/runtime'

function fakeBlock(id: string, period: number, offset: number, priority = 0): RuntimeBlock {
  return {
    id,
    trigger: { period, offset, priority },
    nextTick: offset,
    triggerGroups: [],
  } as unknown as RuntimeBlock
}

function collect(scheduler: Scheduler, ticks: number): Array<Array<string>> {
  const result: Array<Array<string>> = []
  for (let tick = 0; tick < ticks; tick += 1) {
    const due = scheduler.popDue(tick)
    result.push(due.map((block) => block.id))
    scheduler.reschedule(due)
  }
  return result
}

describe('调度器', () => {
  it('按 period / offset 触发', () => {
    const scheduler = new Scheduler([fakeBlock('a', 4, 2), fakeBlock('b', 2, 0)])
    const due = collect(scheduler, 9)
    expect(due[0]).toEqual(['b'])
    expect(due[1]).toEqual([])
    expect(due[2]).toEqual(['a', 'b'])
    expect(due[3]).toEqual([])
    expect(due[4]).toEqual(['b'])
    expect(due[5]).toEqual([])
    expect(due[6]).toEqual(['a', 'b'])
    expect(due[7]).toEqual([])
    expect(due[8]).toEqual(['b'])
  })

  it('同一 tick 按 priority 再按 id 排序', () => {
    const scheduler = new Scheduler([
      fakeBlock('c', 1, 0, 2),
      fakeBlock('b', 1, 0, 1),
      fakeBlock('a', 1, 0, 1),
    ])
    const due = scheduler.popDue(0)
    expect(due.map((block) => block.id)).toEqual(['a', 'b', 'c'])
  })

  it('同一 tick 的 due 块在重排后进入下一个周期', () => {
    const block = fakeBlock('a', 5, 1)
    const scheduler = new Scheduler([block])
    expect(scheduler.popDue(0).map((entry) => entry.id)).toEqual([])
    expect(scheduler.popDue(1).map((entry) => entry.id)).toEqual(['a'])
    scheduler.reschedule([block])
    expect(scheduler.popDue(5).map((entry) => entry.id)).toEqual([])
    expect(scheduler.popDue(6).map((entry) => entry.id)).toEqual(['a'])
  })
})
