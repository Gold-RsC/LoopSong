import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { runSimulationCli } from '../../src/cli/simulate'
import { evaluateProject } from '../../src/engine/testbench'
import { testbenchSchema } from '../../src/schema/testbench'
import { decodeProject, ProjectFormatError } from '../../src/schema/project'

let workDir = ''

const FILTER_SOURCE = `let y = 0
function init() { y = 0 }
function update(u) {
  y += (u - y) * 0.05
  return y
}
function get() { return { y } }
module.exports = { init, update, get }`

function writeProject(project: Record<string, unknown>): string {
  workDir = mkdtempSync(join(tmpdir(), 'loopsong-testbench-'))
  const path = join(workDir, 'project.json')
  writeFileSync(path, JSON.stringify(project), 'utf8')
  return path
}

function staticProject(testbench?: Record<string, unknown>): Record<string, unknown> {
  return {
    version: 1,
    meta: {
      name: '测试工程',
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
        id: 'gain',
        type: 'gain',
        name: '增益',
        position: { x: 200, y: 0 },
        params: { k: 3 },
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
    ...(testbench ? { testbench } : {}),
  }
}

function filterProject(testbench: Record<string, unknown>): Record<string, unknown> {
  return {
    ...staticProject(),
    global: { tickRate: 1000, mode: 'realtime' },
    blocks: [
      {
        id: 'src',
        type: 'constant',
        name: '阶跃输入',
        position: { x: 0, y: 0 },
        params: { value: 1 },
        constexpr: true,
      },
      {
        id: 'filter',
        type: 'functionCall',
        name: '一阶惯性',
        position: { x: 200, y: 0 },
        params: { moduleId: 'test.firstOrder', method: 'update', instanceId: 'default' },
      },
    ],
    connections: [
      { id: 'c1', from: { blockId: 'src', port: 'v' }, to: { blockId: 'filter', port: 'u' } },
    ],
    functionModules: [
      {
        id: 'test.firstOrder',
        name: '测试一阶惯性',
        description: '',
        source: FILTER_SOURCE,
        params: [],
        methods: [
          {
            name: 'update',
            inputs: [{ id: 'u', label: 'u' }],
            outputs: [{ id: 'y', label: 'y' }],
          },
        ],
        getter: { name: 'get', fields: [{ id: 'y', label: 'y' }] },
      },
    ],
    functionInstances: [],
    testbench,
  }
}

afterEach(() => {
  if (workDir) {
    rmSync(workDir, { recursive: true, force: true })
    workDir = ''
  }
  vi.restoreAllMocks()
})

describe('testbench 配置解析', () => {
  it('工程内嵌 testbench 可被 decodeProject 解析', () => {
    const project = decodeProject(
      JSON.stringify(
        staticProject({
          seconds: 0.01,
          metrics: [
            { id: 'final', type: 'final', signal: 'gain.y', min: 6, max: 6 },
            { id: 'err', type: 'rmsError', signal: 'gain.y', reference: 5, max: 0.5 },
          ],
        }),
      ),
    )
    expect(project.testbench?.metrics).toHaveLength(2)
    expect(project.testbench?.seconds).toBe(0.01)
  })

  it('拒绝缺少 reference / fundamentalHz 或时间设置冲突的配置', () => {
    expect(() => decodeProject(JSON.stringify(staticProject({ metrics: [] })))).toThrow(
      ProjectFormatError,
    )
    expect(() =>
      decodeProject(
        JSON.stringify(
          staticProject({ metrics: [{ type: 'rmsError', signal: 'gain.y', max: 1 }] }),
        ),
      ),
    ).toThrow(/reference/)
    expect(() =>
      decodeProject(
        JSON.stringify(staticProject({ metrics: [{ type: 'thd', signal: 'gain.y' }] })),
      ),
    ).toThrow(/fundamentalHz/)
    expect(() =>
      decodeProject(
        JSON.stringify(
          staticProject({
            seconds: 0.1,
            ticks: 100,
            metrics: [{ type: 'final', signal: 'gain.y' }],
          }),
        ),
      ),
    ).toThrow(/二选一/)
    const duplicateResult = testbenchSchema.safeParse({
      metrics: [
        { id: 'dup', type: 'final', signal: 'gain.y' },
        { id: 'dup', type: 'first', signal: 'gain.y' },
      ],
    })
    expect(duplicateResult.success).toBe(false)
  })
})

describe('testbench 指标评估', () => {
  it('按权重计算得分、通过状态与违例', async () => {
    const projectPath = writeProject(
      staticProject({
        name: '增益验收',
        seconds: 0.005,
        metrics: [
          { id: 'final', type: 'final', signal: 'gain.y', min: 6, max: 6, weight: 3 },
          { id: 'err', type: 'rmsError', signal: 'gain.y', reference: 5, max: 0.5, weight: 1 },
        ],
      }),
    )
    const jsonPath = join(workDir, 'eval.json')
    const code = await runSimulationCli([
      '-p',
      projectPath,
      '--evaluate',
      '--json',
      jsonPath,
      '--quiet',
    ])
    expect(code).toBe(1)
    const payload = JSON.parse(readFileSync(jsonPath, 'utf8')) as {
      name: string
      passed: boolean
      failureKind: string
      score: number
      scenarios: Array<{
        id: string
        passed: boolean
        score: number
        metrics: Array<{ id: string; value: number; passed: boolean; excess: number }>
      }>
      violations: Array<Record<string, unknown>>
    }
    expect(payload.name).toBe('增益验收')
    expect(payload.passed).toBe(false)
    expect(payload.failureKind).toBe('metric')
    expect(payload.score).toBe(75)
    expect(payload.scenarios).toHaveLength(1)
    expect(payload.scenarios[0]).toMatchObject({ id: 'default', passed: false, score: 75 })
    expect(payload.scenarios[0].metrics[0]).toMatchObject({
      id: 'final',
      value: 6,
      passed: true,
      excess: 0,
    })
    expect(payload.scenarios[0].metrics[1]).toMatchObject({
      id: 'err',
      value: 1,
      passed: false,
      excess: 0.5,
    })
    expect(payload.violations).toEqual([
      expect.objectContaining({
        scenarioId: 'default',
        metricId: 'err',
        limit: 'max',
        bound: 0.5,
        value: 1,
        excess: 0.5,
      }),
    ])
  })

  it('全部指标达标时返回 0，并支持外部 --testbench 覆盖', async () => {
    const project = staticProject({
      name: '内嵌目标',
      seconds: 0.005,
      metrics: [{ id: 'strict', type: 'final', signal: 'gain.y', max: 1 }],
    })
    const projectPath = writeProject(project)
    const externalPath = join(workDir, 'goals.json')
    writeFileSync(
      externalPath,
      JSON.stringify({
        name: '外部目标',
        seconds: 0.005,
        metrics: [
          { id: 'final', type: 'final', signal: 'gain.y', min: 6, max: 6 },
          { id: 'rms', type: 'rms', signal: 'gain.y', min: 5.9, max: 6.1 },
        ],
      }),
      'utf8',
    )
    const jsonPath = join(workDir, 'external.json')
    const code = await runSimulationCli([
      '-p',
      projectPath,
      '--evaluate',
      '--testbench',
      externalPath,
      '--json',
      jsonPath,
      '--quiet',
    ])
    expect(code).toBe(0)
    const payload = JSON.parse(readFileSync(jsonPath, 'utf8')) as {
      name: string
      passed: boolean
      failureKind: string
      score: number
      violations: unknown[]
    }
    expect(payload.name).toBe('外部目标')
    expect(payload.passed).toBe(true)
    expect(payload.failureKind).toBe('none')
    expect(payload.score).toBe(100)
    expect(payload.violations).toEqual([])
  })

  it('多工况按场景覆盖参数并汇总得分', async () => {
    const projectPath = writeProject(
      staticProject({
        scenarios: [
          { id: 'low', params: { gain: { k: 2 } } },
          { id: 'high', params: { gain: { k: 4 } } },
        ],
        metrics: [{ id: 'final', type: 'final', signal: 'gain.y', min: 3, max: 6 }],
      }),
    )
    const jsonPath = join(workDir, 'scenarios.json')
    const code = await runSimulationCli([
      '-p',
      projectPath,
      '--evaluate',
      '-s',
      '0.005',
      '--json',
      jsonPath,
      '--quiet',
    ])
    expect(code).toBe(1)
    const payload = JSON.parse(readFileSync(jsonPath, 'utf8')) as {
      passed: boolean
      failureKind: string
      score: number
      scenarios: Array<{
        id: string
        passed: boolean
        score: number
        metrics: Array<{ value: number }>
      }>
      violations: Array<{ scenarioId?: string }>
    }
    expect(payload.passed).toBe(false)
    expect(payload.failureKind).toBe('metric')
    expect(payload.score).toBe(50)
    expect(payload.scenarios.map((scenario) => scenario.id)).toEqual(['low', 'high'])
    expect(payload.scenarios[0]).toMatchObject({ passed: true, score: 100 })
    expect(payload.scenarios[0].metrics[0].value).toBe(4)
    expect(payload.scenarios[1]).toMatchObject({ passed: false, score: 0 })
    expect(payload.scenarios[1].metrics[0].value).toBe(8)
    expect(payload.violations).toEqual([
      expect.objectContaining({ scenarioId: 'high', metricId: 'final', limit: 'max', bound: 6 }),
    ])
  })

  it('阶跃响应指标：超调、上升时间与调节时间', () => {
    const project = decodeProject(
      JSON.stringify(
        filterProject({
          seconds: 0.1,
          metrics: [
            { id: 'overshoot', type: 'overshoot', signal: 'filter.y', reference: 1, initial: 0 },
            { id: 'rise', type: 'riseTime', signal: 'filter.y', reference: 1, initial: 0 },
            {
              id: 'settle',
              type: 'settlingTime',
              signal: 'filter.y',
              reference: 1,
              initial: 0,
              tolerance: 0.05,
            },
            {
              id: 'steady',
              type: 'steadyStateError',
              signal: 'filter.y',
              reference: 1,
              window: { fromSeconds: 0.08 },
            },
          ],
        }),
      ),
    )
    const result = evaluateProject(project, project.testbench!)
    const metrics = Object.fromEntries(
      result.scenarios[0].metrics.map((metric) => [metric.id, metric]),
    )
    expect(metrics.overshoot.value).toBeGreaterThanOrEqual(0)
    expect(metrics.overshoot.value).toBeLessThan(1)
    expect(metrics.rise.value).toBeGreaterThan(0.03)
    expect(metrics.rise.value).toBeLessThan(0.06)
    expect(metrics.settle.value).toBeGreaterThan(0.04)
    expect(metrics.settle.value).toBeLessThan(0.08)
    expect(metrics.steady.value).toBeGreaterThan(0)
    expect(metrics.steady.value).toBeLessThan(0.02)
  })

  it('THD 指标复用示波器谐波分析', () => {
    const project = decodeProject(
      JSON.stringify({
        ...staticProject(),
        global: { tickRate: 20000, mode: 'realtime' },
        blocks: [
          {
            id: 'src',
            type: 'function',
            name: '正弦源',
            position: { x: 0, y: 0 },
            params: { waveform: 'sine', amplitude: 1, frequency: 50, phase: 0, offset: 0 },
          },
        ],
        connections: [],
        testbench: {
          seconds: 0.1,
          metrics: [
            { id: 'thd', type: 'thd', signal: 'src.y', fundamentalHz: 50, max: 1 },
            { id: 'rms', type: 'rms', signal: 'src.y', reference: 0, min: 0.7, max: 0.71 },
          ],
        },
      }),
    )
    const result = evaluateProject(project, project.testbench!)
    expect(result.passed).toBe(true)
    expect(result.score).toBe(100)
    const thd = result.scenarios[0].metrics.find((metric) => metric.id === 'thd')
    expect(thd?.value).not.toBeNull()
    expect(thd?.value ?? 100).toBeLessThan(1)
  })

  it('工况运行出错时记录 error 并判为未通过', async () => {
    const project = {
      ...staticProject({
        seconds: 0.005,
        metrics: [{ id: 'final', type: 'final', signal: 'mul.y', max: 1 }],
      }),
      blocks: [
        {
          id: 'big',
          type: 'constant',
          name: '极大',
          position: { x: 0, y: 0 },
          params: { value: 1e308 },
          constexpr: true,
        },
        {
          id: 'ten',
          type: 'constant',
          name: '十',
          position: { x: 0, y: 100 },
          params: { value: 10 },
          constexpr: true,
        },
        {
          id: 'mul',
          type: 'multiply',
          name: '溢出乘法',
          position: { x: 200, y: 0 },
          params: {},
        },
      ],
      connections: [
        { id: 'c1', from: { blockId: 'big', port: 'v' }, to: { blockId: 'mul', port: 'a' } },
        { id: 'c2', from: { blockId: 'ten', port: 'v' }, to: { blockId: 'mul', port: 'b' } },
      ],
    }
    const projectPath = writeProject(project)
    const jsonPath = join(workDir, 'runtime-error.json')
    const code = await runSimulationCli([
      '-p',
      projectPath,
      '--evaluate',
      '--json',
      jsonPath,
      '--quiet',
    ])
    expect(code).toBe(3)
    const payload = JSON.parse(readFileSync(jsonPath, 'utf8')) as {
      passed: boolean
      failureKind: string
      score: number
      errors: Array<{ scenarioId?: string; kind: string; message: string }>
      scenarios: Array<{
        error?: string
        errorKind?: string
        runtimeError?: { blockId?: string }
      }>
    }
    expect(payload.passed).toBe(false)
    expect(payload.failureKind).toBe('runtime')
    expect(payload.score).toBe(0)
    expect(payload.errors[0]).toMatchObject({ scenarioId: 'default', kind: 'runtime' })
    expect(payload.scenarios[0].error).toContain('溢出乘法')
    expect(payload.scenarios[0].errorKind).toBe('runtime')
    expect(payload.scenarios[0].runtimeError?.blockId).toBe('mul')
  })

  it('配置错误（指标信号不存在）返回 2 并写出 failureKind=config', async () => {
    const projectPath = writeProject(
      staticProject({
        seconds: 0.005,
        metrics: [{ id: 'bad', type: 'final', signal: 'missing.y', max: 1 }],
      }),
    )
    const jsonPath = join(workDir, 'config-error.json')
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
      passed: boolean
      failureKind: string
      errors: Array<{ scenarioId?: string; kind: string; message: string }>
      scenarios: Array<{ errorKind?: string; error?: string }>
    }
    expect(payload.passed).toBe(false)
    expect(payload.failureKind).toBe('config')
    expect(payload.errors[0]).toMatchObject({ scenarioId: 'default', kind: 'config' })
    expect(payload.scenarios[0].errorKind).toBe('config')
    expect(payload.scenarios[0].error).toContain('missing')
  })

  it('工程缺少 testbench 时 --evaluate 返回 2 并提示', async () => {
    const projectPath = writeProject(staticProject())
    const jsonPath = join(workDir, 'missing-testbench.json')
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const code = await runSimulationCli([
      '-p',
      projectPath,
      '--evaluate',
      '--json',
      jsonPath,
      '--quiet',
    ])
    expect(code).toBe(2)
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('testbench'))
    const payload = JSON.parse(readFileSync(jsonPath, 'utf8')) as {
      failureKind: string
      errors: Array<{ kind: string; message: string }>
    }
    expect(payload.failureKind).toBe('config')
    expect(payload.errors[0].kind).toBe('config')
  })
})
