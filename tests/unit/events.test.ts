import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { runSimulationCli } from '../../src/cli/simulate'
import { eventScheduleSchema } from '../../src/schema/events'

let workDir = ''

function writeFile(name: string, content: unknown): string {
  if (!workDir) {
    workDir = mkdtempSync(join(tmpdir(), 'loopsong-events-'))
  }
  const path = join(workDir, name)
  writeFileSync(path, typeof content === 'string' ? content : JSON.stringify(content), 'utf8')
  return path
}

function simpleProject(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    version: 1,
    meta: {
      name: '事件测试',
      createdAt: '2026-12-20T00:00:00.000Z',
      updatedAt: '2026-12-20T00:00:00.000Z',
    },
    global: { tickRate: 1000, mode: 'realtime' },
    blocks: [
      {
        id: 'src',
        type: 'constant',
        name: '输入',
        position: { x: 0, y: 0 },
        params: { value: 1 },
        constexpr: true,
      },
      {
        id: 'gain',
        type: 'gain',
        name: '增益',
        position: { x: 200, y: 0 },
        params: { k: 2 },
      },
      {
        id: 'scope',
        type: 'scope',
        name: '示波器',
        position: { x: 400, y: 0 },
        params: {
          bufferSize: 1000,
          timeWindow: 0.02,
          triggerMode: 'auto',
          triggerEdge: 'rising',
          triggerLevel: 0,
          triggerSource: '',
        },
      },
    ],
    connections: [
      { id: 'c1', from: { blockId: 'src', port: 'v' }, to: { blockId: 'gain', port: 'u' } },
      { id: 'c2', from: { blockId: 'gain', port: 'y' }, to: { blockId: 'scope', port: 'ch1' } },
    ],
    components: [],
    ...extra,
  }
}

function componentProject(): Record<string, unknown> {
  return {
    version: 1,
    meta: {
      name: '组件事件测试',
      createdAt: '2026-12-20T00:00:00.000Z',
      updatedAt: '2026-12-20T00:00:00.000Z',
    },
    global: { tickRate: 1000, mode: 'realtime' },
    blocks: [
      {
        id: 'src',
        type: 'constant',
        name: '输入',
        position: { x: 0, y: 0 },
        params: { value: 2 },
        constexpr: true,
      },
      {
        id: 'comp',
        type: 'component',
        name: '控制组件',
        position: { x: 200, y: 0 },
        params: { componentId: 'ctrl' },
      },
      {
        id: 'call',
        type: 'functionCall',
        name: '缩放函数',
        position: { x: 200, y: 180 },
        params: { moduleId: 'test.scale', method: 'update', instanceId: 'default' },
      },
    ],
    connections: [
      { id: 'c1', from: { blockId: 'src', port: 'v' }, to: { blockId: 'comp', port: 'u' } },
      { id: 'c2', from: { blockId: 'src', port: 'v' }, to: { blockId: 'call', port: 'u' } },
    ],
    components: [
      {
        id: 'ctrl',
        name: '控制组件',
        description: '',
        inputs: [{ id: 'u', label: 'u' }],
        outputs: [{ id: 'y', label: 'y' }],
        params: [],
        blocks: [
          {
            id: 'in',
            type: 'componentInput',
            name: '输入',
            position: { x: 0, y: 0 },
            params: { portId: 'u' },
          },
          {
            id: 'inner',
            type: 'gain',
            name: '内增益',
            position: { x: 200, y: 0 },
            params: { k: 1 },
          },
          {
            id: 'out',
            type: 'componentOutput',
            name: '输出',
            position: { x: 400, y: 0 },
            params: { portId: 'y' },
          },
        ],
        connections: [
          { id: 'i1', from: { blockId: 'in', port: 'y' }, to: { blockId: 'inner', port: 'u' } },
          { id: 'i2', from: { blockId: 'inner', port: 'y' }, to: { blockId: 'out', port: 'u' } },
        ],
      },
    ],
    functionModules: [
      {
        id: 'test.scale',
        name: '测试缩放',
        description: '',
        source: `function init(k) { this.k = k }
function update(u) { return u * this.k }
module.exports = { init, update }`,
        params: [{ id: 'k', label: 'k', kind: 'number', defaultValue: 1 }],
        methods: [
          {
            name: 'update',
            inputs: [{ id: 'u', label: 'u' }],
            outputs: [{ id: 'y', label: 'y' }],
          },
        ],
      },
    ],
    functionInstances: [{ id: 'default', moduleId: 'test.scale', initArgs: { k: 1 } }],
  }
}

afterEach(() => {
  if (workDir) {
    rmSync(workDir, { recursive: true, force: true })
    workDir = ''
  }
  vi.restoreAllMocks()
})

describe('事件 schema', () => {
  it('要求唯一触发器与唯一 id，并校验 after / when 字段', () => {
    expect(
      eventScheduleSchema.safeParse({
        events: [{ actions: [{ path: 'gain.k', value: 1 }] }],
      }).success,
    ).toBe(false)
    expect(
      eventScheduleSchema.safeParse({
        events: [
          {
            when: { signal: 'gain.y', op: '>=', level: 1 },
            at: { tick: 1 },
            actions: [{ path: 'gain.k', value: 1 }],
          },
        ],
      }).success,
    ).toBe(false)
    expect(
      eventScheduleSchema.safeParse({
        events: [{ at: { tick: 1, seconds: 0.1 }, actions: [{ path: 'gain.k', value: 1 }] }],
      }).success,
    ).toBe(false)
    expect(
      eventScheduleSchema.safeParse({
        events: [
          { at: { tick: 1 }, actions: [{ path: 'gain.k', value: 1 }] },
          { at: { tick: 2 }, actions: [{ path: 'gain.k', value: 1 }] },
        ],
      }).success,
    ).toBe(true)
    expect(
      eventScheduleSchema.safeParse({
        events: [
          { id: 'a', at: { tick: 1 }, actions: [{ path: 'gain.k', value: 1 }] },
          { id: 'a', at: { tick: 2 }, actions: [{ path: 'gain.k', value: 1 }] },
        ],
      }).success,
    ).toBe(false)
  })
})

describe('命令行事件调度', () => {
  it('--at-tick / --at-seconds 在指定 tick 前生效并输出事件回执', async () => {
    const projectPath = writeFile('project.json', simpleProject())
    const jsonPath = join(workDir, 'run.json')
    const code = await runSimulationCli([
      '-p',
      projectPath,
      '-n',
      '5',
      '--signal',
      'gain.y',
      '--at-tick',
      '2:gain.k=5',
      '--at-tick',
      '2:gain.k=7',
      '--at-seconds',
      '0.004:src.value=2',
      '--summary',
      '--json',
      jsonPath,
      '--quiet',
    ])
    expect(code).toBe(0)
    const payload = JSON.parse(readFileSync(jsonPath, 'utf8')) as {
      signals: Record<string, number>
      measurements: Record<string, { min: number; max: number; first: number; last: number }>
      events: {
        total: number
        applied: number
        occurrences: number
        items: Array<{
          id: string
          source: string
          triggerKind: string
          triggerTick: number
          effectiveTick: number
          actions: Array<{ path: string; value: unknown }>
        }>
      }
    }
    // tick 0-1: gain=2; tick 2-3: gain=7 (same tick multiple events order); tick 4: inputValues=2 -> 7*2? gain k=7, u=2 => 14
    expect(payload.signals['gain.y']).toBe(14)
    expect(payload.measurements['gain.y']).toMatchObject({
      first: 2,
      last: 14,
      min: 2,
      max: 14,
    })
    expect(payload.events.total).toBe(3)
    expect(payload.events.applied).toBe(3)
    expect(payload.events.occurrences).toBe(3)
    expect(payload.events.items.map((item) => item.id)).toEqual(['cli-1', 'cli-2', 'cli-3'])
    expect(payload.events.items[0]).toMatchObject({
      source: 'cli-inline',
      triggerKind: 'at',
      triggerTick: 2,
      effectiveTick: 2,
      actions: [{ path: 'gain.k', value: 5 }],
    })
    expect(payload.events.items[2]).toMatchObject({
      triggerTick: 4,
      actions: [{ path: 'src.value', value: 2 }],
    })
  })

  it('--events 支持 when 条件、after 延迟链与事件回执', async () => {
    const projectPath = writeFile('project.json', simpleProject())
    const eventsPath = writeFile('events.json', {
      events: [
        {
          id: 'cond',
          when: { signal: 'gain.y', op: '>=', level: 1, forTicks: 2 },
          actions: [{ path: 'gain.k', value: 1 }],
        },
        {
          id: 'recover',
          after: { event: 'cond', delaySeconds: 0.002 },
          actions: [{ path: 'gain.k', value: 3 }],
        },
      ],
    })
    const jsonPath = join(workDir, 'when.json')
    const code = await runSimulationCli([
      '-p',
      projectPath,
      '-n',
      '6',
      '--signal',
      'gain.y',
      '--events',
      eventsPath,
      '--json',
      jsonPath,
      '--quiet',
    ])
    expect(code).toBe(0)
    const payload = JSON.parse(readFileSync(jsonPath, 'utf8')) as {
      signals: Record<string, number>
      events: {
        total: number
        applied: number
        occurrences: number
        items: Array<{
          id: string
          source: string
          triggerKind: string
          triggerTick: number
          effectiveTick: number
          triggeredBy?: string
          condition?: { signal: string; value: number }
          actions: Array<{ path: string; value: unknown }>
        }>
      }
    }
    // y: ticks 0,1 = 2; tick 2,3 = 1 (cond applied); tick 4,5 = 3 (recover after +2 ticks)
    expect(payload.signals['gain.y']).toBe(3)
    expect(payload.events).toMatchObject({ total: 2, applied: 2, occurrences: 2 })
    expect(payload.events.items[0]).toMatchObject({
      id: 'cond',
      source: 'cli-file',
      triggerKind: 'when',
      triggerTick: 1,
      effectiveTick: 2,
      condition: { signal: 'gain.y', value: 2 },
      actions: [{ path: 'gain.k', value: 1 }],
    })
    expect(payload.events.items[1]).toMatchObject({
      id: 'recover',
      triggerKind: 'after',
      triggerTick: 2,
      effectiveTick: 4,
      triggeredBy: 'cond',
      actions: [{ path: 'gain.k', value: 3 }],
    })
  })

  it('when 的 once=false 可在条件重新满足后再次触发', async () => {
    const projectPath = writeFile('project.json', simpleProject())
    const eventsPath = writeFile('events-repeat.json', {
      events: [
        { id: 'low1', at: { tick: 2 }, actions: [{ path: 'gain.k', value: 1 }] },
        {
          id: 'restore',
          when: { signal: 'gain.y', op: '<=', level: 1 },
          once: false,
          actions: [{ path: 'gain.k', value: 2 }],
        },
        { id: 'low2', at: { tick: 5 }, actions: [{ path: 'gain.k', value: 1 }] },
      ],
    })
    const jsonPath = join(workDir, 'repeat.json')
    const code = await runSimulationCli([
      '-p',
      projectPath,
      '-n',
      '8',
      '--signal',
      'gain.y',
      '--events',
      eventsPath,
      '--json',
      jsonPath,
      '--quiet',
    ])
    expect(code).toBe(0)
    const payload = JSON.parse(readFileSync(jsonPath, 'utf8')) as {
      signals: Record<string, number>
      events: { total: number; applied: number; occurrences: number; items: Array<{ id: string }> }
    }
    expect(payload.signals['gain.y']).toBe(2)
    expect(payload.events).toMatchObject({ total: 3, applied: 3, occurrences: 4 })
    expect(payload.events.items.map((item) => item.id)).toEqual([
      'low1',
      'restore',
      'low2',
      'restore',
    ])
  })

  it('事件文件错误与非法内联格式返回用法 / 配置错误', async () => {
    const projectPath = writeFile('project.json', simpleProject())
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    expect(
      await runSimulationCli(['-p', projectPath, '--at-tick', 'abc:gain.k=1', '--quiet']),
    ).toBe(2)
    const badFile = writeFile('bad-events.json', {
      events: [{ at: { tick: 1 }, when: { signal: 'gain.y', op: '>', level: 1 }, actions: [] }],
    })
    expect(await runSimulationCli(['-p', projectPath, '--events', badFile, '--quiet'])).toBe(2)
    errorSpy.mockRestore()
  })
})

describe('testbench 统一覆盖与场景事件', () => {
  it('scenario.overrides 支持组件内部参数与函数实例 initArgs', async () => {
    const project = componentProject()
    const withTestbench = {
      ...project,
      testbench: {
        seconds: 0.005,
        scenarios: [
          {
            id: 'custom',
            overrides: {
              'component:ctrl.inner.k': 3,
              'function:test.scale#default.k': 5,
            },
          },
        ],
        metrics: [
          { id: 'comp_y', type: 'final', signal: 'comp::out.y', min: 6, max: 6 },
          { id: 'call_y', type: 'final', signal: 'call.y', min: 10, max: 10 },
        ],
      },
    }
    const projectPath = writeFile('component.json', withTestbench)
    const jsonPath = join(workDir, 'overrides.json')
    const code = await runSimulationCli([
      '-p',
      projectPath,
      '--evaluate',
      '--json',
      jsonPath,
      '--quiet',
    ])
    expect(code).toBe(0)
    const payload = JSON.parse(readFileSync(jsonPath, 'utf8')) as {
      passed: boolean
      scenarios: Array<{
        metrics: Array<{ id: string; value: number }>
        events: { total: number }
      }>
    }
    expect(payload.passed).toBe(true)
    expect(payload.scenarios[0].metrics.map((metric) => metric.value)).toEqual([6, 10])
    expect(payload.scenarios[0].events.total).toBe(0)
  })

  it('场景事件支持运行时组件内部块参数与函数 initArgs，并可被 CLI 事件合并', async () => {
    const project = componentProject()
    const withTestbench = {
      ...project,
      testbench: {
        seconds: 0.006,
        scenarios: [
          {
            id: 'timeline',
            events: [
              {
                id: 'comp-step',
                at: { tick: 2 },
                actions: [{ path: 'component:ctrl.inner.k', value: 5 }],
              },
              {
                id: 'call-step',
                after: { event: 'comp-step', delayTicks: 1 },
                actions: [{ path: 'function:test.scale#default.k', value: 10 }],
              },
            ],
          },
        ],
        metrics: [
          { id: 'comp_y', type: 'final', signal: 'comp::out.y', min: 10, max: 10 },
          { id: 'call_y', type: 'final', signal: 'call.y', min: 20, max: 20 },
        ],
      },
    }
    const projectPath = writeFile('component-events.json', withTestbench)
    const jsonPath = join(workDir, 'component-events.json.out')
    const code = await runSimulationCli([
      '-p',
      projectPath,
      '--evaluate',
      '--json',
      jsonPath,
      '--quiet',
    ])
    expect(code).toBe(0)
    const payload = JSON.parse(readFileSync(jsonPath, 'utf8')) as {
      passed: boolean
      scenarios: Array<{
        metrics: Array<{ id: string; value: number }>
        events: {
          total: number
          applied: number
          occurrences: number
          items: Array<{
            id: string
            source: string
            triggerKind: string
            triggerTick: number
            effectiveTick: number
            triggeredBy?: string
          }>
        }
      }>
    }
    expect(payload.passed).toBe(true)
    expect(payload.scenarios[0].metrics.map((metric) => metric.value)).toEqual([10, 20])
    expect(payload.scenarios[0].events).toMatchObject({
      total: 2,
      applied: 2,
      occurrences: 2,
    })
    expect(payload.scenarios[0].events.items[0]).toMatchObject({
      id: 'comp-step',
      source: 'scenario',
      triggerKind: 'at',
      triggerTick: 2,
      effectiveTick: 2,
    })
    expect(payload.scenarios[0].events.items[1]).toMatchObject({
      id: 'call-step',
      triggerKind: 'after',
      triggerTick: 2,
      effectiveTick: 3,
      triggeredBy: 'comp-step',
    })
  })

  it('事件配置错误（路径不存在）判为 config 失败', async () => {
    const projectPath = writeFile(
      'bad-event-project.json',
      simpleProject({
        testbench: {
          seconds: 0.002,
          events: [{ id: 'bad', at: { tick: 0 }, actions: [{ path: 'missing.k', value: 1 }] }],
          metrics: [{ id: 'final', type: 'final', signal: 'gain.y' }],
        },
      }),
    )
    const jsonPath = join(workDir, 'bad-event-result.json')
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const code = await runSimulationCli([
      '-p',
      projectPath,
      '--evaluate',
      '--json',
      jsonPath,
      '--quiet',
    ])
    errorSpy.mockRestore()
    expect(code).toBe(2)
    const payload = JSON.parse(readFileSync(jsonPath, 'utf8')) as {
      failureKind: string
      errors: Array<{ kind: string; message: string }>
      scenarios: Array<{ errorKind?: string; error?: string }>
    }
    expect(payload.failureKind).toBe('config')
    expect(payload.errors[0]).toMatchObject({ kind: 'config' })
    expect(payload.scenarios[0].errorKind).toBe('config')
    expect(payload.scenarios[0].error).toContain('missing')
  })

  it('sweep 普通候选也应用 CLI 事件', async () => {
    const projectPath = writeFile('sweep-events.json', simpleProject())
    const jsonPath = join(workDir, 'sweep-events.out.json')
    const code = await runSimulationCli([
      '-p',
      projectPath,
      '-n',
      '3',
      '--signal',
      'gain.y',
      '--sweep',
      'gain.k=2,4',
      '--at-tick',
      '1:src.value=0',
      '--json',
      jsonPath,
      '--quiet',
    ])
    expect(code).toBe(0)
    const payload = JSON.parse(readFileSync(jsonPath, 'utf8')) as {
      candidates: Array<{
        signals: Record<string, number>
        events?: { total: number; applied: number }
      }>
    }
    // tick 0: src=1 -> y=k; tick 1: inputValues u=0 -> y=0; tick 2: 0
    expect(payload.candidates.map((candidate) => candidate.signals['gain.y'])).toEqual([0, 0])
    expect(payload.candidates[0].events).toMatchObject({ total: 1, applied: 1 })
  })
})
