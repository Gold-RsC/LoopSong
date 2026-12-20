import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { runSimulationCli } from '../../src/cli/simulate'

let workDir = ''

function workPath(name: string): string {
  if (!workDir) {
    workDir = mkdtempSync(join(tmpdir(), 'loopsong-cli-query-'))
  }
  return join(workDir, name)
}

function writeFile(name: string, content: unknown): string {
  const path = workPath(name)
  writeFileSync(path, typeof content === 'string' ? content : JSON.stringify(content), 'utf8')
  return path
}

function simpleProject(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    version: 1,
    meta: {
      name: '查询测试',
      createdAt: '2026-12-20T00:00:00.000Z',
      updatedAt: '2026-12-20T00:00:00.000Z',
    },
    global: { tickRate: 1000, mode: 'realtime' },
    signals: { Y: 'gain.y' },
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
        position: { x: 260, y: 0 },
        params: { k: 3 },
      },
      {
        id: 'scope',
        type: 'scope',
        name: '示波器',
        position: { x: 520, y: 0 },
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

function customFunctionProject(): Record<string, unknown> {
  return simpleProject({
    blocks: [
      ...(simpleProject().blocks as unknown[]),
      {
        id: 'call',
        type: 'functionCall',
        name: '缩放',
        position: { x: 400, y: 200 },
        params: { moduleId: 'test.scale', method: 'update', instanceId: 'default' },
      },
    ],
    functionModules: [
      {
        id: 'test.scale',
        name: '测试缩放',
        description: '自定义缩放',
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
  })
}

afterEach(() => {
  if (workDir) {
    rmSync(workDir, { recursive: true, force: true })
    workDir = ''
  }
  vi.restoreAllMocks()
})

describe('CLI 查询命令', () => {
  it('--validate --json 返回格式 / 校验 / 编译与布局结果', async () => {
    const projectPath = writeFile('valid.json', simpleProject())
    const jsonPath = workPath('validate.json')
    const code = await runSimulationCli([
      '--validate',
      '-p',
      projectPath,
      '--audit-layout',
      '--json',
      jsonPath,
      '--quiet',
    ])
    expect(code).toBe(0)
    const payload = JSON.parse(readFileSync(jsonPath, 'utf8')) as {
      ok: boolean
      name: string
      formatErrors: string[]
      issues: unknown[]
      compile: { ok: boolean; simulation: boolean; issues: unknown[] }
      layout: { ok: boolean; issues: unknown[] }
      presentation: string
      groups: number
      signals: number
      testbench: boolean
    }
    expect(payload).toMatchObject({
      ok: true,
      name: '查询测试',
      formatErrors: [],
      compile: { ok: true, simulation: true },
      layout: { ok: true },
      presentation: 'compact',
      groups: 0,
      signals: 1,
      testbench: false,
    })

    const overlapPath = writeFile(
      'overlap.json',
      simpleProject({
        blocks: [
          {
            id: 'a',
            type: 'constant',
            name: 'a',
            position: { x: 0, y: 0 },
            params: { value: 1 },
            constexpr: true,
          },
          {
            id: 'b',
            type: 'constant',
            name: 'b',
            position: { x: 0, y: 0 },
            params: { value: 2 },
            constexpr: true,
          },
        ],
        connections: [],
        signals: {},
      }),
    )
    const layoutJson = workPath('overlap-result.json')
    const overlapCode = await runSimulationCli([
      '--validate',
      '-p',
      overlapPath,
      '--audit-layout',
      '--json',
      layoutJson,
      '--quiet',
    ])
    expect(overlapCode).toBe(1)
    const overlapPayload = JSON.parse(readFileSync(layoutJson, 'utf8')) as {
      ok: boolean
      layout: { ok: boolean; issues: Array<{ kind: string }> }
    }
    expect(overlapPayload.ok).toBe(false)
    expect(overlapPayload.layout.ok).toBe(false)
    expect(overlapPayload.layout.issues[0].kind).toBe('overlap')
  })

  it('--validate 对非法 JSON 输出 formatErrors', async () => {
    const badPath = writeFile('bad.json', '{ not json')
    const jsonPath = workPath('bad-result.json')
    const code = await runSimulationCli([
      '--validate',
      '-p',
      badPath,
      '--json',
      jsonPath,
      '--quiet',
    ])
    expect(code).toBe(1)
    const payload = JSON.parse(readFileSync(jsonPath, 'utf8')) as {
      ok: boolean
      formatErrors: string[]
      compile: { ok: boolean }
    }
    expect(payload.ok).toBe(false)
    expect(payload.formatErrors.length).toBeGreaterThan(0)
    expect(payload.compile.ok).toBe(false)
  })

  it('--list-signals --json 返回结构化信号列表与别名', async () => {
    const projectPath = writeFile('signals.json', simpleProject())
    const jsonPath = workPath('signals.out.json')
    const code = await runSimulationCli([
      '-p',
      projectPath,
      '--list-signals',
      '--json',
      jsonPath,
      '--quiet',
    ])
    expect(code).toBe(0)
    const payload = JSON.parse(readFileSync(jsonPath, 'utf8')) as Array<{
      signal: string
      alias: string | null
      aliases: string[]
      blockId: string
      blockName: string
      blockType: string
      port: string
      portLabel: string | null
      kind: string
      unit: string | null
    }>
    expect(Array.isArray(payload)).toBe(true)
    const gainSignal = payload.find((entry) => entry.signal === 'gain.y')
    expect(gainSignal).toMatchObject({
      signal: 'gain.y',
      alias: 'Y',
      aliases: ['Y'],
      blockId: 'gain',
      blockName: '增益',
      blockType: 'gain',
      port: 'y',
      portLabel: 'y',
      kind: 'number',
    })
  })

  it('--list-functions --json 合并内置与工程自定义函数对象', async () => {
    const jsonPath = workPath('functions-builtin.json')
    const builtinCode = await runSimulationCli(['--list-functions', '--json', jsonPath, '--quiet'])
    expect(builtinCode).toBe(0)
    const builtinPayload = JSON.parse(readFileSync(jsonPath, 'utf8')) as {
      functions: Array<{ id: string; source: string; methods: Array<{ name: string }> }>
    }
    expect(builtinPayload.functions.some((entry) => entry.id === 'builtin.module.pi')).toBe(true)
    expect(builtinPayload.functions.every((entry) => entry.source === 'builtin')).toBe(true)

    const projectPath = writeFile('custom-functions.json', customFunctionProject())
    const projectJson = workPath('functions-project.json')
    const projectCode = await runSimulationCli([
      '-p',
      projectPath,
      '--list-functions',
      '--json',
      projectJson,
      '--quiet',
    ])
    expect(projectCode).toBe(0)
    const projectPayload = JSON.parse(readFileSync(projectJson, 'utf8')) as {
      functions: Array<{
        id: string
        source: string
        params: Array<{ id: string }>
        methods: Array<{ name: string; inputs: Array<{ id: string }> }>
      }>
    }
    const custom = projectPayload.functions.find((entry) => entry.id === 'test.scale')
    expect(custom).toMatchObject({
      id: 'test.scale',
      source: 'project',
      params: [{ id: 'k' }],
      methods: [{ name: 'update', inputs: [{ id: 'u' }] }],
    })
  })

  it('--describe-block 查询元件定义并支持 --quiet JSON 输出', async () => {
    const jsonPath = workPath('gain-block.json')
    const code = await runSimulationCli(['--describe-block', 'gain', '--json', jsonPath, '--quiet'])
    expect(code).toBe(0)
    const payload = JSON.parse(readFileSync(jsonPath, 'utf8')) as {
      block: {
        type: string
        label: string
        category: string
        inputs: Array<{ id: string }>
        outputs: Array<{ id: string }>
        defaultParams: { k: number }
      }
    }
    expect(payload.block).toMatchObject({
      type: 'gain',
      category: 'math',
      inputs: [{ id: 'u' }],
      outputs: [{ id: 'y' }],
      defaultParams: { k: 1 },
    })

    const logs: string[] = []
    vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => {
      logs.push(args.map(String).join(' '))
    })
    const stdoutCode = await runSimulationCli(['--describe-block', 'pi', '--quiet'])
    expect(stdoutCode).toBe(0)
    const stdoutPayload = JSON.parse(logs.join('\n')) as { block: { type: string } }
    expect(stdoutPayload.block.type).toBe('pi')

    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const missingCode = await runSimulationCli(['--describe-block', 'missing', '--quiet'])
    errorSpy.mockRestore()
    expect(missingCode).toBe(1)
  })
})

describe('trace 与 summary 增强', () => {
  it('trace 支持区间 / 周期采样、信号过滤、快照上限与参数修改事件', async () => {
    const projectPath = writeFile('trace-project.json', simpleProject())
    const tracePath = workPath('trace-range.json')
    const jsonPath = workPath('trace-range.out.json')
    const code = await runSimulationCli([
      '-p',
      projectPath,
      '-n',
      '5',
      '--signal',
      'gain.y',
      '--at-tick',
      '2:gain.k=5',
      '--trace',
      tracePath,
      '--trace-from',
      '1',
      '--trace-to',
      '3',
      '--trace-every',
      '1',
      '--trace-tick',
      '4',
      '--trace-signal',
      'Y',
      '--trace-max-snapshots',
      '10',
      '--json',
      jsonPath,
      '--quiet',
    ])
    expect(code).toBe(0)
    const trace = JSON.parse(readFileSync(tracePath, 'utf8')) as {
      signalFilter: string[] | null
      snapshotPolicy: {
        requested: number
        requestedTicks: number[]
        maxSnapshots: number
        captured: number
        truncated: boolean
      }
      tickSnapshots: Record<
        string,
        Array<{
          blockId: string
          executed: boolean
          inputs: Record<string, number> | null
          outputs: Record<string, number>
        }>
      >
      blocks: Record<
        string,
        { lastExecution?: { inputs: Record<string, number>; outputs: Record<string, number> } }
      >
      events: Array<{ kind: string; tick?: number; path?: string; value?: unknown }>
    }
    expect(trace.signalFilter).toEqual(['gain.y'])
    expect(trace.snapshotPolicy).toMatchObject({
      requested: 4,
      requestedTicks: [1, 2, 3, 4],
      maxSnapshots: 10,
      captured: 4,
      truncated: false,
    })
    expect(Object.keys(trace.tickSnapshots)).toEqual(['1', '2', '3', '4'])
    const gainAt2 = trace.tickSnapshots['2'].find((entry) => entry.blockId === 'gain')
    expect(gainAt2?.outputs).toEqual({ y: 10 })
    expect(gainAt2?.inputs).toEqual({})
    expect(trace.blocks.gain.lastExecution?.outputs).toEqual({ y: 10 })
    expect(trace.blocks.gain.lastExecution?.inputs).toEqual({})
    expect(trace.events).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: 'parameterChange',
          tick: 2,
          path: 'gain.k',
          value: 5,
        }),
      ]),
    )
  })

  it('trace 快照数量超限与无效过滤信号报配置错误', async () => {
    const projectPath = writeFile('trace-limit.json', simpleProject())
    const tracePath = workPath('trace-limit.out.json')
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const limitCode = await runSimulationCli([
      '-p',
      projectPath,
      '-n',
      '300',
      '--trace',
      tracePath,
      '--trace-from',
      '0',
      '--trace-to',
      '250',
      '--trace-every',
      '1',
      '--trace-max-snapshots',
      '200',
      '--quiet',
    ])
    expect(limitCode).toBe(2)
    const badSignalCode = await runSimulationCli([
      '-p',
      projectPath,
      '-n',
      '2',
      '--trace',
      tracePath,
      '--trace-signal',
      'missing.y',
      '--quiet',
    ])
    errorSpy.mockRestore()
    expect(badSignalCode).toBe(2)
  })

  it('--summary 输出 AC 有效值、THD / 谐波与 RMS 包络，常量信号返回空谐波', async () => {
    const sineProject = writeFile('sine.json', {
      ...simpleProject(),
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
      signals: {},
    })
    const sineJson = workPath('sine-summary.json')
    const sineCode = await runSimulationCli([
      '-p',
      sineProject,
      '-s',
      '0.1',
      '--signal',
      'src.y',
      '--summary',
      '--json',
      sineJson,
      '--quiet',
    ])
    expect(sineCode).toBe(0)
    const sinePayload = JSON.parse(readFileSync(sineJson, 'utf8')) as {
      measurements: Record<
        string,
        {
          acRms: number
          absoluteMax: number
          crestFactor: number
          frequencyMethod: string
          frequencyReliable: boolean
          thdPercent: number
          harmonics: Array<{ order: number; relativePercent: number }>
          rmsEnvelope: { min: number; max: number; mean: number; ripplePercent: number }
        }
      >
    }
    const sineSummary = sinePayload.measurements['src.y']
    expect(sineSummary.acRms).toBeCloseTo(Math.SQRT1_2, 2)
    expect(sineSummary.absoluteMax).toBeCloseTo(1, 2)
    expect(sineSummary.crestFactor).toBeCloseTo(Math.SQRT2, 1)
    expect(sineSummary.frequencyMethod).toBe('midpoint-hysteresis')
    expect(sineSummary.frequencyReliable).toBe(true)
    expect(sineSummary.thdPercent).toBeLessThan(1)
    expect(Array.isArray(sineSummary.harmonics)).toBe(true)
    expect(sineSummary.rmsEnvelope.mean).toBeCloseTo(Math.SQRT1_2, 1)
    expect(sineSummary.rmsEnvelope.ripplePercent).toBeGreaterThanOrEqual(0)

    const constantProject = writeFile('constant.json', simpleProject())
    const constantJson = workPath('constant-summary.json')
    const constantCode = await runSimulationCli([
      '-p',
      constantProject,
      '-n',
      '5',
      '--signal',
      'gain.y',
      '--summary',
      '--json',
      constantJson,
      '--quiet',
    ])
    expect(constantCode).toBe(0)
    const constantPayload = JSON.parse(readFileSync(constantJson, 'utf8')) as {
      measurements: Record<
        string,
        {
          acRms: number
          frequencyReliable: boolean
          thdPercent: number | null
          harmonics: unknown[]
          rmsEnvelope: unknown
        }
      >
    }
    const constantSummary = constantPayload.measurements['gain.y']
    expect(constantSummary.acRms).toBeCloseTo(0, 6)
    expect(constantSummary.frequencyReliable).toBe(false)
    expect(constantSummary.thdPercent).toBeNull()
    expect(constantSummary.harmonics).toEqual([])
    expect(constantSummary.rmsEnvelope).toBeNull()
  })
})
