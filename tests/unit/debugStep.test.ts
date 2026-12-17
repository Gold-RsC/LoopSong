import { describe, expect, it } from 'vitest'
import { hydrateBuiltinProject } from '../../src/components/hydrate'
import { compileProject } from '../../src/engine/compile'
import { createTutorialLessonProject } from '../../src/examples/tutorialLessons'
import { decodeProject } from '../../src/schema/project'

function compileLesson(id: Parameters<typeof createTutorialLessonProject>[0]) {
  const hydrated = hydrateBuiltinProject(
    decodeProject(JSON.stringify(createTutorialLessonProject(id))),
  )
  const { simulation, issues } = compileProject(hydrated)
  expect(issues.filter((issue) => issue.severity === 'error')).toEqual([])
  expect(simulation).not.toBeNull()
  return simulation!
}

describe('调试单步（tick 内按拓扑序逐块执行）', () => {
  it('按拓扑序逐块产生输出，最后一块完成后才结束 tick', () => {
    const simulation = compileLesson('trigger')
    const first = simulation.debugStep()
    expect(first).toMatchObject({
      tick: 0,
      index: 1,
      total: 3,
      blockId: 'trigger',
      frozen: false,
      tickCompleted: false,
    })
    expect(first?.outputs.trig).toBe(1)
    expect(simulation.tick).toBe(0)
    expect(simulation.getOutputValue('a', 'y')).toBe(0)

    const second = simulation.debugStep()
    expect(second).toMatchObject({
      tick: 0,
      index: 2,
      blockId: 'a',
      frozen: false,
      tickCompleted: false,
    })
    expect(second?.outputs.y).toBe(1)
    expect(second?.outputs.prev).toBe(0)
    expect(second?.outputs.__done).toBe(1)
    expect(second?.executedBlockIds).toEqual(['trigger', 'a'])
    expect(simulation.getOutputValue('b', 'y')).toBe(0)

    const third = simulation.debugStep()
    expect(third).toMatchObject({
      tick: 0,
      index: 3,
      blockId: 'b',
      frozen: false,
      tickCompleted: true,
    })
    expect(third?.outputs.y).toBe(1)
    expect(simulation.tick).toBe(1)
    expect(simulation.getOutputValue('b', 'y')).toBe(1)
    expect(simulation.getAllOutputValues().a?.y).toBe(1)
  })

  it('冻结块在单步中被标记且不产生新数据输出、完成信号清零', () => {
    const simulation = compileLesson('trigger')
    simulation.debugStep()
    simulation.debugStep()
    simulation.debugStep()
    simulation.updateParams('condition', { value: 0 })
    const nextTrigger = simulation.debugStep()
    expect(nextTrigger).toMatchObject({ tick: 1, blockId: 'trigger', frozen: false })
    expect(nextTrigger?.outputs.trig).toBe(0)
    const frozenA = simulation.debugStep()
    expect(frozenA).toMatchObject({ tick: 1, blockId: 'a', frozen: true, tickCompleted: false })
    expect(frozenA?.outputs.y).toBe(1)
    expect(frozenA?.outputs.__done).toBe(0)
    const frozenB = simulation.debugStep()
    expect(frozenB).toMatchObject({ tick: 1, blockId: 'b', frozen: true, tickCompleted: true })
    expect(frozenB?.outputs.y).toBe(1)
    expect(frozenB?.outputs.__done).toBe(0)
    expect(simulation.tick).toBe(2)
  })

  it('tick 中途切换普通单步/运行会补完剩余块，不丢状态', () => {
    const simulation = compileLesson('trigger')
    simulation.debugStep()
    expect(simulation.tick).toBe(0)
    expect(simulation.getOutputValue('a', 'y')).toBe(0)
    simulation.advance(1)
    expect(simulation.tick).toBe(1)
    expect(simulation.getOutputValue('a', 'y')).toBe(1)
    expect(simulation.getOutputValue('b', 'y')).toBe(1)
    simulation.advance(1)
    expect(simulation.tick).toBe(2)
    expect(simulation.getOutputValue('a', 'y')).toBe(2)
    expect(simulation.getOutputValue('b', 'y')).toBe(3)
  })

  it('getter / 反馈 / 组件演示工程可在实际画布中编译并调试单步', () => {
    const getterSim = compileLesson('getter')
    const steps = []
    for (let index = 0; index < 3; index += 1) {
      const step = getterSim.debugStep()
      if (step) {
        steps.push(step)
      }
    }
    expect(steps.map((step) => step.blockId)).toEqual(['clock', 'update', 'getter'])
    expect(steps[1]?.outputs.__done).toBe(1)
    expect(steps[2]?.outputs.output).toBeDefined()
    expect(steps[2]?.outputs.previousError).toBeCloseTo(1, 5)
    expect(steps[2]?.tickCompleted).toBe(true)

    const feedbackSim = compileLesson('feedback')
    feedbackSim.advance(3)
    expect(feedbackSim.getOutputValue('sum', 'y')).toBe(3)
    expect(feedbackSim.getProbeReadings().probe?.value).toBe(3)

    const componentSim = compileLesson('component')
    const seenIds: string[] = []
    let completed = false
    for (let index = 0; index < 20 && !completed; index += 1) {
      const step = componentSim.debugStep()
      if (!step) {
        break
      }
      seenIds.push(step.blockId)
      completed = step.tickCompleted
    }
    expect(completed).toBe(true)
    expect(seenIds.some((id) => id.startsWith('comp::'))).toBe(true)
    expect(componentSim.getProbeReadings().probe?.value).toBe(4)
  })
})
