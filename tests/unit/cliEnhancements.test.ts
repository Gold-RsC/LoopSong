import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { runSimulationCli } from '../../src/cli/simulate'

let workDir = ''

function ensureDir(): string {
  if (!workDir) {
    workDir = mkdtempSync(join(tmpdir(), 'loopsong-cli-enhancements-'))
  }
  return workDir
}

function workPath(name: string): string {
  return join(ensureDir(), name)
}

function writeProject(name = 'project.json', overrides: Record<string, unknown> = {}): string {
  const path = workPath(name)
  const project = {
    version: 1,
    meta: {
      name: 'CLI 增强测试',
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
      metrics: [{ id: 'final_v', type: 'final', signal: 'gain.y', min: 5, max: 7 }],
    },
    ...overrides,
  }
  writeFileSync(path, JSON.stringify(project), 'utf8')
  return path
}

afterEach(() => {
  if (workDir) {
    rmSync(workDir, { recursive: true, force: true })
    workDir = ''
  }
  vi.restoreAllMocks()
})

describe('CLI 增强功能', () => {
  it('query function 输出单个模块详情与源码', async () => {
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => undefined)
    try {
      expect(await runSimulationCli(['query', 'function', 'builtin.module.pid', '--quiet'])).toBe(0)
      const payload = JSON.parse(logSpy.mock.calls.flat().join('\n')) as {
        function: { id: string; source: string; code: string; methods: unknown[] }
      }
      expect(payload.function).toMatchObject({ id: 'builtin.module.pid', source: 'builtin' })
      expect(payload.function.code.length).toBeGreaterThan(0)
      expect(payload.function.methods.length).toBeGreaterThan(0)

      logSpy.mockClear()
      expect(await runSimulationCli(['query', 'function', 'missing.module', '--quiet'])).toBe(1)
    } finally {
      logSpy.mockRestore()
    }
  })

  it('check layout --json 输出结构化布局结果', async () => {
    const projectPath = writeProject()
    const jsonPath = workPath('layout.json')
    expect(
      await runSimulationCli(['check', 'layout', '-p', projectPath, '--json', jsonPath, '--quiet']),
    ).toBe(0)
    const okPayload = JSON.parse(readFileSync(jsonPath, 'utf8')) as {
      ok: boolean
      issues: unknown[]
    }
    expect(okPayload).toMatchObject({ ok: true, issues: [] })

    const overlap = JSON.parse(readFileSync(projectPath, 'utf8')) as {
      blocks: Array<{ id: string; position: { x: number; y: number } }>
    }
    const src = overlap.blocks.find((block) => block.id === 'src')
    const gainBlock = overlap.blocks.find((block) => block.id === 'gain')
    if (!src || !gainBlock) throw new Error('测试工程缺少块')
    gainBlock.position = { ...src.position }
    const overlapPath = workPath('overlap.json')
    writeFileSync(overlapPath, JSON.stringify(overlap), 'utf8')
    const failJsonPath = workPath('layout-fail.json')
    expect(
      await runSimulationCli([
        'check',
        'layout',
        '-p',
        overlapPath,
        '--json',
        failJsonPath,
        '--quiet',
      ]),
    ).toBe(1)
    const failPayload = JSON.parse(readFileSync(failJsonPath, 'utf8')) as {
      ok: boolean
      issues: unknown[]
    }
    expect(failPayload.ok).toBe(false)
    expect(failPayload.issues.length).toBeGreaterThan(0)
  })

  it('eval sweep --sweep-top 裁剪输出但保留 total', async () => {
    const projectPath = writeProject('sweep.json', {
      testbench: {
        seconds: 0.005,
        metrics: [{ id: 'final_v', type: 'final', signal: 'gain.y', min: 6, max: 6 }],
      },
    })
    const jsonPath = workPath('sweep-top.json')
    expect(
      await runSimulationCli([
        'eval',
        'sweep',
        '-p',
        projectPath,
        '--sweep',
        'gain.k=1,2,3',
        '--sweep-top',
        '1',
        '--json',
        jsonPath,
        '--quiet',
      ]),
    ).toBe(0)
    const payload = JSON.parse(readFileSync(jsonPath, 'utf8')) as {
      sweep: { total: number; returned: number }
      candidates: Array<{ rank: number; passed: boolean; assignments: Record<string, unknown> }>
    }
    expect(payload.sweep).toMatchObject({ total: 3, returned: 1 })
    expect(payload.candidates).toHaveLength(1)
    expect(payload.candidates[0]).toMatchObject({ rank: 1, passed: true })
    expect(payload.candidates[0].assignments['gain.k']).toBe(3)
  })

  it('eval evaluate --baseline 支持回归对比、容差与 --fail-on-regression', async () => {
    const projectPath = writeProject()
    const baselinePath = workPath('baseline.json')
    expect(
      await runSimulationCli([
        'eval',
        'evaluate',
        '-p',
        projectPath,
        '--json',
        baselinePath,
        '--quiet',
      ]),
    ).toBe(0)

    const comparePath = workPath('compare.json')
    expect(
      await runSimulationCli([
        'eval',
        'evaluate',
        '-p',
        projectPath,
        '--set',
        'gain.k=3.1',
        '--baseline',
        baselinePath,
        '--baseline-tolerance',
        '0.1',
        '--json',
        comparePath,
        '--quiet',
      ]),
    ).toBe(0)
    const comparePayload = JSON.parse(readFileSync(comparePath, 'utf8')) as {
      baseline: {
        ok: boolean
        compared: number
        regressions: unknown[]
        changed: Array<{ key: string; delta: number }>
      }
    }
    expect(comparePayload.baseline).toMatchObject({ ok: false, compared: 1, regressions: [] })
    expect(comparePayload.baseline.changed).toHaveLength(1)
    expect(comparePayload.baseline.changed[0].key).toBe('default:final_v')
    expect(comparePayload.baseline.changed[0].delta).toBeCloseTo(0.2, 6)

    expect(
      await runSimulationCli([
        'eval',
        'evaluate',
        '-p',
        projectPath,
        '--set',
        'gain.k=3.1',
        '--baseline',
        baselinePath,
        '--baseline-tolerance',
        '0.1',
        '--fail-on-regression',
        '--quiet',
      ]),
    ).toBe(1)

    const regressionPath = workPath('regression.json')
    expect(
      await runSimulationCli([
        'eval',
        'evaluate',
        '-p',
        projectPath,
        '--set',
        'gain.k=2',
        '--baseline',
        baselinePath,
        '--json',
        regressionPath,
        '--quiet',
      ]),
    ).toBe(1)
    const regressionPayload = JSON.parse(readFileSync(regressionPath, 'utf8')) as {
      baseline: { ok: boolean; regressions: Array<{ reason: string; key: string }> }
    }
    expect(regressionPayload.baseline.ok).toBe(false)
    expect(regressionPayload.baseline.regressions[0]).toMatchObject({
      key: 'default:final_v',
      reason: 'pass-to-fail',
    })

    const badBaseline = workPath('bad-baseline.json')
    writeFileSync(badBaseline, '{}', 'utf8')
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    expect(
      await runSimulationCli([
        'eval',
        'evaluate',
        '-p',
        projectPath,
        '--baseline',
        badBaseline,
        '--quiet',
      ]),
    ).toBe(2)
    expect(errorSpy.mock.calls.flat().join('\n')).toContain('baseline')
  })

  it('eval evaluate --report 写出 Markdown 报告并校验扩展名', async () => {
    const projectPath = writeProject()
    const reportPath = workPath('report.md')
    expect(
      await runSimulationCli([
        'eval',
        'evaluate',
        '-p',
        projectPath,
        '--report',
        reportPath,
        '--quiet',
      ]),
    ).toBe(0)
    const report = readFileSync(reportPath, 'utf8')
    expect(report).toContain('# 评估报告：')
    expect(report).toContain('## 工况汇总')
    expect(report).toContain('final_v')
    expect(report).toContain('评估报告')

    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    expect(
      await runSimulationCli([
        'eval',
        'evaluate',
        '-p',
        projectPath,
        '--report',
        workPath('report.html'),
        '--quiet',
      ]),
    ).toBe(2)
    expect(errorSpy.mock.calls.flat().join('\n')).toContain('.md')
  })

  it('eval evaluate 的 warnings 写入 JSON 并打印警告', async () => {
    const projectPath = writeProject('warning.json', {
      testbench: {
        seconds: 0.005,
        metrics: [
          {
            id: 'late',
            type: 'final',
            signal: 'gain.y',
            window: { fromSeconds: 0.1 },
          },
        ],
      },
    })
    const jsonPath = workPath('warning.json.out.json')
    expect(
      await runSimulationCli([
        'eval',
        'evaluate',
        '-p',
        projectPath,
        '--json',
        jsonPath,
        '--quiet',
      ]),
    ).toBe(1)
    const payload = JSON.parse(readFileSync(jsonPath, 'utf8')) as {
      warnings: Array<{ metricId?: string; message: string }>
    }
    expect(payload.warnings[0]).toMatchObject({ metricId: 'late' })
    expect(payload.warnings[0].message).toContain('超出运行时长')

    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => undefined)
    expect(await runSimulationCli(['eval', 'evaluate', '-p', projectPath])).toBe(1)
    expect(logSpy.mock.calls.flat().join('\n')).toContain('警告：')
  })
})
