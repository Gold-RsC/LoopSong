import { describe, expect, it } from 'vitest'
import { hydrateBuiltinProject } from '../../src/components/hydrate'
import { compileProject } from '../../src/engine/compile'
import { createTutorialPracticeProject } from '../../src/examples/tutorial'
import {
  TUTORIAL_LESSON_LABELS,
  createTutorialLessonProject,
  type TutorialLessonId,
} from '../../src/examples/tutorialLessons'
import { decodeProject } from '../../src/schema/project'
import { validateProject } from '../../src/schema/validate'
import { useTutorialStore } from '../../src/store/tutorialStore'

describe('新手教程练习工程与演示工程', () => {
  it('练习工程可解析、校验并编译运行，包含信号链与测量元件', () => {
    const project = createTutorialPracticeProject()
    const hydrated = hydrateBuiltinProject(decodeProject(JSON.stringify(project)))
    expect(validateProject(hydrated).filter((issue) => issue.severity === 'error')).toEqual([])
    const { simulation, issues } = compileProject(hydrated)
    expect(issues.filter((issue) => issue.severity === 'error')).toEqual([])
    expect(simulation).not.toBeNull()
    simulation?.advance(200)
    const readings = simulation?.getProbeReadings() ?? {}
    expect(readings.probe).toBeDefined()
    expect(Number.isFinite(readings.probe.value)).toBe(true)
    expect(readings.probe.min).toBeLessThanOrEqual(readings.probe.max)
  })

  it('所有章节演示工程都可直接编译运行在真实画布上', () => {
    for (const lessonId of Object.keys(TUTORIAL_LESSON_LABELS) as TutorialLessonId[]) {
      const project = createTutorialLessonProject(lessonId)
      const hydrated = hydrateBuiltinProject(decodeProject(JSON.stringify(project)))
      expect(validateProject(hydrated).filter((issue) => issue.severity === 'error')).toEqual([])
      const { simulation, issues } = compileProject(hydrated)
      expect(issues.filter((issue) => issue.severity === 'error')).toEqual([])
      expect(simulation).not.toBeNull()
      simulation?.advance(2)
    }
  })

  it('顺序层教程工程：默认可出现读取先于累加，添加顺序约束后同 tick 先累加再读取', () => {
    const lesson = hydrateBuiltinProject(
      decodeProject(JSON.stringify(createTutorialLessonProject('order'))),
    )
    expect(validateProject(lesson).filter((issue) => issue.severity === 'error')).toEqual([])
    const plain = compileProject(lesson)
    expect(plain.simulation).not.toBeNull()
    expect(plain.simulation?.debugStep()?.blockId).toBe('peek')
    plain.simulation?.advance(1)
    const peekPlain = plain.simulation?.blocks.find((block) => block.id === 'peek')
    expect(peekPlain?.outputValues[0]).toBe(0)

    const ordered = {
      ...lesson,
      orderPolicy: 'strict' as const,
      orderEdges: [{ id: 'ord_bump_peek', from: 'bump', to: 'peek' }],
    }
    expect(validateProject(ordered).filter((issue) => issue.severity === 'error')).toEqual([])
    const compiled = compileProject(ordered)
    expect(compiled.simulation).not.toBeNull()
    expect(compiled.simulation?.debugStep()?.blockId).toBe('bump')
    expect(compiled.simulation?.debugStep()?.blockId).toBe('peek')
    const peekOrdered = compiled.simulation?.blocks.find((block) => block.id === 'peek')
    expect(peekOrdered?.outputValues[0]).toBe(1)
  })

  it('教程状态支持打开、步骤切换、任务勾选与关闭', () => {
    const store = useTutorialStore.getState()
    store.openTutorial()
    expect(useTutorialStore.getState().open).toBe(true)
    expect(useTutorialStore.getState().stepIndex).toBe(0)
    useTutorialStore.getState().goToStep(3)
    expect(useTutorialStore.getState().stepIndex).toBe(3)
    useTutorialStore.getState().goToStep(-2)
    expect(useTutorialStore.getState().stepIndex).toBe(0)
    useTutorialStore.getState().markTaskCompleted('place-block')
    expect(useTutorialStore.getState().completedTasks['place-block']).toBe(true)
    useTutorialStore.getState().closeTutorial()
    expect(useTutorialStore.getState().open).toBe(false)
    useTutorialStore.getState().openTutorial()
    expect(useTutorialStore.getState().completedTasks).toEqual({})
  })
})
