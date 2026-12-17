import { describe, expect, it } from 'vitest'
import { hydrateBuiltinProject } from '../../src/components/hydrate'
import { compileProject } from '../../src/engine/compile'
import {
  DEMO_IDS,
  FEEDBACK_DEMO_IDS,
  FUNCTION_DEMO_IDS,
  compileDemoProject,
  createAnatomyDemoSimulation,
  createFeedbackDemoProject,
  createGetterDemoProject,
  createComponentScopeDemoProject,
  createInputSourceDemoProject,
  createRunDemoProject,
  createSignalLayersDemoProject,
  createTriggerDemoSimulation,
} from '../../src/editor/tutorialDemos'
import { createTutorialPracticeProject } from '../../src/examples/tutorial'
import { decodeProject } from '../../src/schema/project'
import { validateProject } from '../../src/schema/validate'
import { useTutorialStore } from '../../src/store/tutorialStore'

describe('新手教程', () => {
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

  it('触发演示与三态解剖使用真实引擎：冻结保持数据、完成信号清零、断线回到根作用域', () => {
    const { simulation, snapshot } = createTriggerDemoSimulation(true)
    expect(snapshot).toMatchObject({
      frozenIds: [],
      trig: 1,
      aValue: 6,
      bValue: 12,
      aDone: 1,
      bDone: 1,
    })
    simulation.updateParams(DEMO_IDS.flag, { value: 0 })
    simulation.advance(1)
    const frozen = simulation.getFrozenBlockIds()
    expect(frozen).toEqual(expect.arrayContaining([DEMO_IDS.a, DEMO_IDS.b]))
    expect(simulation.getOutputValue(DEMO_IDS.trig, 'trig')).toBe(0)
    expect(simulation.getOutputValue(DEMO_IDS.a, 'y')).toBe(6)
    expect(simulation.getOutputValue(DEMO_IDS.b, 'y')).toBe(12)
    expect(simulation.getOutputValue(DEMO_IDS.a, '__done')).toBe(0)
    expect(simulation.getOutputValue(DEMO_IDS.b, '__done')).toBe(0)

    simulation.updateParams(DEMO_IDS.flag, { value: 1 })
    simulation.advance(1)
    expect(simulation.getOutputValue(DEMO_IDS.a, 'y')).toBe(6)
    expect(simulation.getOutputValue(DEMO_IDS.b, 'y')).toBe(12)
    expect(simulation.getOutputValue(DEMO_IDS.a, '__done')).toBe(1)

    const active = createAnatomyDemoSimulation('active')
    expect(active.snapshot).toMatchObject({ frozenIds: [], aValue: 6, bValue: 12, aDone: 1 })
    const anatomyFrozen = createAnatomyDemoSimulation('frozen')
    expect(anatomyFrozen.snapshot.frozenIds).toEqual(
      expect.arrayContaining([DEMO_IDS.a, DEMO_IDS.b]),
    )
    expect(anatomyFrozen.snapshot).toMatchObject({
      trig: 0,
      aValue: 6,
      bValue: 12,
      aDone: 0,
      bDone: 0,
    })
    const root = createAnatomyDemoSimulation('root')
    expect(root.snapshot).toMatchObject({
      frozenIds: [],
      aValue: 6,
      bValue: 12,
      aDone: 0,
      bDone: 0,
    })
    expect(root.project.connections.some((connection) => connection.to.port === '__trigger')).toBe(
      false,
    )
  })

  it('运行演示使用真实练习工程同参数链路，能产生探针读数与示波器帧', () => {
    const project = createRunDemoProject()
    expect(validateProject(project).filter((issue) => issue.severity === 'error')).toEqual([])
    const { simulation } = compileDemoProject(project)
    simulation.advance(400)
    const reading = simulation.getProbeReadings()[DEMO_IDS.probe]
    expect(reading).toBeDefined()
    expect(Number.isFinite(reading.value)).toBe(true)
    const frame = simulation.getScopeFrames().find((entry) => entry.scopeId === DEMO_IDS.scope)
    expect(frame).toBeDefined()
    expect(frame?.channels.length).toBe(2)
    expect((frame?.time.length ?? 0) > 0).toBe(true)
    expect(frame?.channels[0]?.data.length).toBe(frame?.time.length)
  })

  it('信号图层 / 输入设定值 / 反馈回边 / getter 演示工程与真实引擎一致', () => {
    const layers = createSignalLayersDemoProject()
    expect(validateProject(layers).filter((issue) => issue.severity === 'error')).toEqual([])
    const { simulation: layerSim } = compileDemoProject(layers)
    layerSim.advance(1)
    expect(layerSim.getOutputValue('demo-layer-compare', 'y')).toBe(1)
    expect(layerSim.getOutputValue('demo-layer-gain', 'y')).toBe(4)

    for (const connected of [false, true]) {
      const inputProject = createInputSourceDemoProject(connected)
      expect(validateProject(inputProject).filter((issue) => issue.severity === 'error')).toEqual(
        [],
      )
      const { simulation } = compileDemoProject(inputProject)
      simulation.advance(1)
      expect(simulation.getOutputValue('demo-input-gain', 'y')).toBe(4)
    }

    const feedback = createFeedbackDemoProject()
    expect(validateProject(feedback).filter((issue) => issue.severity === 'error')).toEqual([])
    const { simulation: feedbackSim } = compileDemoProject(feedback)
    feedbackSim.advance(1)
    expect(feedbackSim.getOutputValue(FEEDBACK_DEMO_IDS.sum, 'y')).toBe(1)
    feedbackSim.advance(2)
    expect(feedbackSim.getOutputValue(FEEDBACK_DEMO_IDS.sum, 'y')).toBe(3)

    const getterProject = createGetterDemoProject(['output', 'previousError'])
    expect(validateProject(getterProject).filter((issue) => issue.severity === 'error')).toEqual([])
    const { simulation: getterSim } = compileDemoProject(getterProject)
    getterSim.advance(1)
    const output = getterSim.getOutputValue(FUNCTION_DEMO_IDS.getter, 'output')
    const previousError = getterSim.getOutputValue(FUNCTION_DEMO_IDS.getter, 'previousError')
    expect(Number.isFinite(output)).toBe(true)
    expect(previousError).toBeCloseTo(1, 5)
    expect(getterSim.getOutputValue(FUNCTION_DEMO_IDS.update, '__done')).toBe(1)

    const singleField = createGetterDemoProject(['output'])
    const { simulation: singleSim } = compileDemoProject(singleField)
    singleSim.advance(1)
    expect(singleSim.getOutputValue(FUNCTION_DEMO_IDS.getter, 'output')).toBeDefined()
    expect(singleSim.getOutputValue(FUNCTION_DEMO_IDS.getter, 'previousError')).toBeUndefined()
  })

  it('组件作用域演示使用真实展开：触发为低时整个组件冻结保持输出，断线回到根作用域', () => {
    const project = createComponentScopeDemoProject(1, true)
    expect(validateProject(project).filter((issue) => issue.severity === 'error')).toEqual([])
    const { simulation } = compileDemoProject(project)
    simulation.advance(1)
    expect(simulation.getOutputValue('demo-cscope-comp::demo-cscope-out', 'y')).toBe(4)
    expect(simulation.getOutputValue('demo-cscope-comp', '__done')).toBe(1)
    simulation.updateParams('demo-cscope-flag', { value: 0 })
    simulation.advance(1)
    expect(simulation.getOutputValue('demo-cscope-comp::demo-cscope-out', 'y')).toBe(4)
    expect(simulation.getOutputValue('demo-cscope-comp', '__done')).toBe(0)
    expect(
      simulation
        .getFrozenBlockIds()
        .some((id) => id.includes('demo-cscope-comp') || id === 'demo-cscope-comp'),
    ).toBe(true)

    const root = createComponentScopeDemoProject(1, false)
    const { simulation: rootSim } = compileDemoProject(root)
    rootSim.advance(1)
    expect(rootSim.getOutputValue('demo-cscope-comp::demo-cscope-out', 'y')).toBe(4)
    expect(rootSim.getOutputValue('demo-cscope-comp', '__done')).toBeUndefined()
    expect(
      rootSim
        .getFrozenBlockIds()
        .some((id) => id.includes('demo-cscope-comp') || id === 'demo-cscope-comp'),
    ).toBe(false)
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
