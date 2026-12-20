import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { runSimulationCli } from '../../src/cli/simulate'

let workDir = ''

function writeProject(overrides: Record<string, unknown> = {}): string {
  workDir = mkdtempSync(join(tmpdir(), 'loopsong-cli-commands-'))
  const path = join(workDir, 'project.json')
  const project = {
    version: 1,
    meta: {
      name: '子命令测试',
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
    testbench: {
      seconds: 0.005,
      metrics: [{ id: 'final', type: 'final', signal: 'gain.y', min: 6, max: 6 }],
    },
    ...overrides,
  }
  writeFileSync(path, JSON.stringify(project), 'utf8')
  return path
}

function workPath(name: string): string {
  return join(workDir, name)
}

afterEach(() => {
  if (workDir) {
    rmSync(workDir, { recursive: true, force: true })
    workDir = ''
  }
})

describe('CLI 子命令语法', () => {
  it('提供总览、模块与子命令三级帮助', async () => {
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => undefined)
    try {
      expect(await runSimulationCli(['--help'])).toBe(0)
      const overview = logSpy.mock.calls.flat().join('\n')
      expect(overview).toContain('sim')
      expect(overview).toContain('eval')
      expect(overview).toContain('check')
      expect(overview).toContain('query')

      logSpy.mockClear()
      expect(await runSimulationCli(['sim', '--help'])).toBe(0)
      expect(logSpy.mock.calls.flat().join('\n')).toContain('sim trace')

      logSpy.mockClear()
      expect(await runSimulationCli(['help', 'eval', 'sweep'])).toBe(0)
      expect(logSpy.mock.calls.flat().join('\n')).toContain('--sweep')

      logSpy.mockClear()
      expect(await runSimulationCli(['query', 'block', '--help'])).toBe(0)
      expect(logSpy.mock.calls.flat().join('\n')).toContain('query block')
    } finally {
      logSpy.mockRestore()
    }
  })

  it('sim run / sim summary / sim trace 子命令', async () => {
    const projectPath = writeProject()
    const resultPath = workPath('run.json')
    const summaryPath = workPath('summary.json')
    const tracePath = workPath('trace.json')

    expect(
      await runSimulationCli([
        'sim',
        'run',
        '-p',
        projectPath,
        '-n',
        '5',
        '--signal',
        'gain.y',
        '--json',
        resultPath,
        '--quiet',
      ]),
    ).toBe(0)
    const result = JSON.parse(readFileSync(resultPath, 'utf8')) as {
      signals: Record<string, number>
    }
    expect(result.signals['gain.y']).toBe(6)

    expect(
      await runSimulationCli([
        'sim',
        'summary',
        '-p',
        projectPath,
        '-s',
        '0.01',
        '--signal',
        'src.v',
        '--json',
        summaryPath,
        '--quiet',
      ]),
    ).toBe(0)
    const summary = JSON.parse(readFileSync(summaryPath, 'utf8')) as {
      measurements: Record<string, { mean: number }>
    }
    expect(summary.measurements['src.v'].mean).toBe(2)

    expect(
      await runSimulationCli([
        'sim',
        'trace',
        '-p',
        projectPath,
        '-n',
        '5',
        '--trace',
        tracePath,
        '--trace-from',
        '1',
        '--trace-to',
        '2',
        '--quiet',
      ]),
    ).toBe(0)
    const trace = JSON.parse(readFileSync(tracePath, 'utf8')) as {
      executionOrder: unknown[]
      tickSnapshots: Record<string, unknown>
    }
    expect(trace.executionOrder.length).toBeGreaterThan(0)
    expect(Object.keys(trace.tickSnapshots)).toEqual(['1', '2'])
  })

  it('eval evaluate / eval sweep 子命令', async () => {
    const projectPath = writeProject()
    const evalPath = workPath('eval.json')
    expect(
      await runSimulationCli([
        'eval',
        'evaluate',
        '-p',
        projectPath,
        '--json',
        evalPath,
        '--quiet',
      ]),
    ).toBe(0)
    const evaluation = JSON.parse(readFileSync(evalPath, 'utf8')) as {
      passed: boolean
      score: number
    }
    expect(evaluation.passed).toBe(true)
    expect(evaluation.score).toBe(100)

    const failingPath = writeProject({
      testbench: {
        seconds: 0.005,
        metrics: [{ id: 'final', type: 'final', signal: 'gain.y', min: 7 }],
      },
    })
    expect(await runSimulationCli(['eval', 'evaluate', '-p', failingPath, '--quiet'])).toBe(1)

    const sweepPath = workPath('sweep.json')
    expect(
      await runSimulationCli([
        'eval',
        'sweep',
        '-p',
        projectPath,
        '--sweep',
        'gain.k=2,3',
        '--json',
        sweepPath,
        '--quiet',
      ]),
    ).toBe(0)
    const sweep = JSON.parse(readFileSync(sweepPath, 'utf8')) as {
      sweep: { mode: string; total: number }
      candidates: Array<{ rank: number; passed: boolean }>
    }
    expect(sweep.sweep).toMatchObject({ mode: 'evaluate', total: 2 })
    expect(sweep.candidates[0].passed).toBe(true)

    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    expect(await runSimulationCli(['eval', 'sweep', '-p', projectPath, '--quiet'])).toBe(2)
    errorSpy.mockRestore()
  })

  it('check validate / check layout 与 query 子命令', async () => {
    const projectPath = writeProject()
    const validatePath = workPath('validate.json')
    expect(
      await runSimulationCli([
        'check',
        'validate',
        '-p',
        projectPath,
        '--audit-layout',
        '--json',
        validatePath,
        '--quiet',
      ]),
    ).toBe(0)
    const validation = JSON.parse(readFileSync(validatePath, 'utf8')) as {
      ok: boolean
      layout: { ok: boolean }
    }
    expect(validation.ok).toBe(true)
    expect(validation.layout.ok).toBe(true)

    expect(await runSimulationCli(['check', 'layout', '-p', projectPath, '--quiet'])).toBe(0)

    const signalsPath = workPath('signals.json')
    expect(
      await runSimulationCli([
        'query',
        'signals',
        '-p',
        projectPath,
        '--json',
        signalsPath,
        '--quiet',
      ]),
    ).toBe(0)
    const signals = JSON.parse(readFileSync(signalsPath, 'utf8')) as Array<{ signal: string }>
    expect(signals.some((entry) => entry.signal === 'gain.y')).toBe(true)

    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => undefined)
    try {
      expect(await runSimulationCli(['query', 'block', 'gain', '--quiet'])).toBe(0)
      const block = JSON.parse(logSpy.mock.calls.flat().join('\n')) as { block: { type: string } }
      expect(block.block.type).toBe('gain')

      logSpy.mockClear()
      expect(await runSimulationCli(['query', 'functions', '--quiet'])).toBe(0)
      const functions = JSON.parse(logSpy.mock.calls.flat().join('\n')) as {
        functions: unknown[]
      }
      expect(functions.functions.length).toBeGreaterThan(0)
    } finally {
      logSpy.mockRestore()
    }
  })

  it('拒绝未知子命令、缺失子命令与缺失 --trace', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    try {
      expect(await runSimulationCli(['sim'])).toBe(2)
      expect(errorSpy.mock.calls.flat().join('\n')).toContain('缺少子命令')
      expect(await runSimulationCli(['sim', 'unknown'])).toBe(2)
      expect(errorSpy.mock.calls.flat().join('\n')).toContain('未知子命令')
      expect(await runSimulationCli(['query', 'block', '--quiet'])).toBe(2)
      expect(await runSimulationCli(['sim', 'trace', '-p', writeProject(), '--quiet'])).toBe(2)
    } finally {
      errorSpy.mockRestore()
    }
  })
})
