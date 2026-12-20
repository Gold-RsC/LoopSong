import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { applyOverrideValue, parseOverrideValue } from '../../src/cli/options/overrides'
import { runSimulationCli } from '../../src/cli/simulate'
import { expandSweepAssignments, parseSweepSpec } from '../../src/cli/options/sweep'
import { decodeProject } from '../../src/schema/project'

let workDir = ''

function writeProject(project: Record<string, unknown>): string {
  workDir = mkdtempSync(join(tmpdir(), 'loopsong-sweep-'))
  const path = join(workDir, 'project.json')
  writeFileSync(path, JSON.stringify(project), 'utf8')
  return path
}

function staticProject(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    version: 1,
    meta: {
      name: '扫描测试',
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
    ...extra,
  }
}

afterEach(() => {
  if (workDir) {
    rmSync(workDir, { recursive: true, force: true })
    workDir = ''
  }
  vi.restoreAllMocks()
})

describe('sweep 参数语法', () => {
  it('解析列表、数值范围与 JSON 数组', () => {
    expect(parseSweepSpec('pi.kp=1,2,4')).toEqual({ path: 'pi.kp', values: [1, 2, 4] })
    expect(parseSweepSpec('pi.kp=1..2:0.5')).toEqual({
      path: 'pi.kp',
      values: [1, 1.5, 2],
    })
    expect(parseSweepSpec('gain.k=0.1..0.3:0.1')).toEqual({
      path: 'gain.k',
      values: [0.1, 0.2, 0.3],
    })
    expect(parseSweepSpec('mode=["sine","square"]')).toEqual({
      path: 'mode',
      values: ['sine', 'square'],
    })
    expect(parseSweepSpec('enable=[true,false]')).toEqual({
      path: 'enable',
      values: [true, false],
    })
  })

  it('拒绝非法范围、重复路径与过大组合', () => {
    expect(() => parseSweepSpec('gain.k')).toThrow(/格式/)
    expect(() => parseSweepSpec('gain.k=5..1:1')).toThrow(/起点/)
    expect(() => parseSweepSpec('gain.k=1..5:0')).toThrow(/步长/)
    expect(() => parseSweepSpec('gain.k=1,,2')).toThrow(/空项/)
    expect(() =>
      expandSweepAssignments([
        { path: 'gain.k', values: [1, 2] },
        { path: 'gain.k', values: [3, 4] },
      ]),
    ).toThrow(/重复/)
    expect(() =>
      expandSweepAssignments([
        { path: 'a.x', values: Array.from({ length: 100 }, (_, index) => index) },
        { path: 'a.y', values: Array.from({ length: 100 }, (_, index) => index) },
      ]),
    ).toThrow(/上限/)
  })

  it('展开为笛卡尔积候选', () => {
    const assignments = expandSweepAssignments([
      { path: 'pi.kp', values: [1, 2] },
      { path: 'pi.ki', values: [10, 20] },
    ])
    expect(assignments).toEqual([
      { 'pi.kp': 1, 'pi.ki': 10 },
      { 'pi.kp': 1, 'pi.ki': 20 },
      { 'pi.kp': 2, 'pi.ki': 10 },
      { 'pi.kp': 2, 'pi.ki': 20 },
    ])
  })
})

describe('参数覆盖路径', () => {
  function overrideProject() {
    return decodeProject(
      JSON.stringify({
        version: 1,
        meta: {
          name: '覆盖测试',
          createdAt: '2026-12-20T00:00:00.000Z',
          updatedAt: '2026-12-20T00:00:00.000Z',
        },
        global: { tickRate: 1000, mode: 'realtime' },
        blocks: [
          {
            id: 'gain',
            type: 'gain',
            name: '增益',
            position: { x: 0, y: 0 },
            params: { k: 1 },
          },
        ],
        connections: [],
        components: [
          {
            id: 'comp',
            name: '组件',
            description: '',
            inputs: [],
            outputs: [],
            params: [],
            blocks: [
              {
                id: 'inner',
                type: 'gain',
                name: '内部增益',
                position: { x: 0, y: 0 },
                params: { k: 2 },
              },
            ],
            connections: [],
          },
        ],
        functionInstances: [{ id: 'default', moduleId: 'test.mod', initArgs: { k: 1 } }],
      }),
    )
  }

  it('支持顶层参数、输入设定值、函数实例 initArgs 与组件内部块参数', () => {
    const project = overrideProject()
    applyOverrideValue(project, 'gain.k', 5)
    expect(project.blocks[0].params.k).toBe(5)

    applyOverrideValue(project, 'gain.inputValues.u', 2.5)
    expect(project.blocks[0].inputValues?.u).toBe(2.5)

    applyOverrideValue(project, 'instance:default.k', 3)
    expect(project.functionInstances?.[0].initArgs.k).toBe(3)

    applyOverrideValue(project, 'function:test.mod#second.k', 7)
    expect(project.functionInstances).toEqual(
      expect.arrayContaining([
        { id: 'default', moduleId: 'test.mod', initArgs: { k: 3 } },
        { id: 'second', moduleId: 'test.mod', initArgs: { k: 7 } },
      ]),
    )

    applyOverrideValue(project, 'component:comp.inner.k', 9)
    expect(project.components[0].blocks[0].params.k).toBe(9)

    expect(parseOverrideValue('2.5')).toBe(2.5)
    expect(parseOverrideValue('true')).toBe(true)
    expect(parseOverrideValue('sine')).toBe('sine')
  })

  it('路径错误时给出明确提示', () => {
    const project = overrideProject()
    expect(() => applyOverrideValue(project, 'missing.k', 1)).toThrow(/找不到顶层块 missing/)
    expect(() => applyOverrideValue(project, 'instance:missing.k', 1)).toThrow(/找不到函数实例/)
    expect(() => applyOverrideValue(project, 'gain.inputValues.u', 'x')).toThrow(/有限数值/)
    expect(() => applyOverrideValue(project, 'component:comp.missing.k', 1)).toThrow(
      /找不到块 missing/,
    )
    expect(() => applyOverrideValue(project, 'function:other#default.k', 1)).toThrow(/不一致/)
  })
})

describe('命令行参数扫描 --sweep', () => {
  it('无 testbench 时输出每个候选的最终值与测量摘要', async () => {
    const projectPath = writeProject(staticProject())
    const jsonPath = join(workDir, 'sweep.json')
    const code = await runSimulationCli([
      '-p',
      projectPath,
      '-n',
      '2',
      '--signal',
      'gain.y',
      '--sweep',
      'gain.k=2,4,6',
      '--json',
      jsonPath,
      '--quiet',
    ])
    expect(code).toBe(0)
    const payload = JSON.parse(readFileSync(jsonPath, 'utf8')) as {
      sweep: { mode: string; total: number; ticks: number }
      candidates: Array<{
        rank: number
        assignments: Record<string, number>
        ok: boolean
        signals: Record<string, number>
        summary: Record<string, { max: number; min: number; mean: number }>
      }>
    }
    expect(payload.sweep).toMatchObject({ mode: 'summary', total: 3, ticks: 2 })
    expect(payload.candidates.map((candidate) => candidate.rank)).toEqual([1, 2, 3])
    expect(payload.candidates.map((candidate) => candidate.assignments['gain.k'])).toEqual([
      2, 4, 6,
    ])
    expect(payload.candidates.map((candidate) => candidate.signals['gain.y'])).toEqual([4, 8, 12])
    expect(payload.candidates[0].summary['gain.y']).toMatchObject({ min: 4, max: 4, mean: 4 })
  })

  it('有 testbench 时按评估结果排序并保留失败原因', async () => {
    const projectPath = writeProject(
      staticProject({
        testbench: {
          seconds: 0.005,
          metrics: [
            {
              id: 'err',
              type: 'rmsError',
              signal: 'gain.y',
              reference: 8,
              max: 0.5,
            },
          ],
        },
      }),
    )
    const jsonPath = join(workDir, 'sweep-eval.json')
    const code = await runSimulationCli([
      '-p',
      projectPath,
      '--sweep',
      'gain.k=2,4,6',
      '--json',
      jsonPath,
      '--quiet',
    ])
    expect(code).toBe(0)
    const payload = JSON.parse(readFileSync(jsonPath, 'utf8')) as {
      sweep: { mode: string; total: number }
      candidates: Array<{
        rank: number
        assignments: Record<string, number>
        ok: boolean
        passed: boolean
        score: number
        violationExcess: number
        evaluation: {
          scenarios: Array<{ metrics: Array<{ id: string; value: number; passed: boolean }> }>
        }
      }>
    }
    expect(payload.sweep).toMatchObject({ mode: 'evaluate', total: 3 })
    expect(payload.candidates.map((candidate) => candidate.assignments['gain.k'])).toEqual([
      4, 2, 6,
    ])
    expect(payload.candidates[0]).toMatchObject({
      rank: 1,
      passed: true,
      score: 100,
      violationExcess: 0,
    })
    expect(payload.candidates[0].evaluation.scenarios[0].metrics[0]).toMatchObject({
      id: 'err',
      value: 0,
      passed: true,
    })
    expect(payload.candidates[1]).toMatchObject({ rank: 2, passed: false, score: 0 })
    expect(payload.candidates[1].violationExcess).toBeCloseTo(3.5, 6)
  })

  it('可扫描函数对象 initArgs，并记录单个候选的运行错误', async () => {
    const project = {
      ...staticProject(),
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
          id: 'call',
          type: 'functionCall',
          name: '缩放',
          position: { x: 200, y: 0 },
          params: { moduleId: 'test.scale', method: 'update', instanceId: 'default' },
        },
      ],
      connections: [
        { id: 'c1', from: { blockId: 'src', port: 'v' }, to: { blockId: 'call', port: 'u' } },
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
    const projectPath = writeProject(project)
    const jsonPath = join(workDir, 'sweep-function.json')
    const code = await runSimulationCli([
      '-p',
      projectPath,
      '-n',
      '2',
      '--signal',
      'call.y',
      '--sweep',
      'function:test.scale#default.k=2,5',
      '--json',
      jsonPath,
      '--quiet',
    ])
    expect(code).toBe(0)
    const payload = JSON.parse(readFileSync(jsonPath, 'utf8')) as {
      candidates: Array<{
        assignments: Record<string, number>
        signals: Record<string, number>
        ok: boolean
      }>
    }
    expect(payload.candidates.map((candidate) => candidate.signals['call.y'])).toEqual([4, 10])
    expect(
      payload.candidates.map((candidate) => candidate.assignments['function:test.scale#default.k']),
    ).toEqual([2, 5])

    // 让一次候选产生运行错误：高增益超出乘法有限范围（用极大参数模拟）
    const errorPath = join(workDir, 'sweep-error.json')
    const errorCode = await runSimulationCli([
      '-p',
      projectPath,
      '-n',
      '1',
      '--signal',
      'call.y',
      '--sweep',
      'function:test.scale#default.k=2,1e308',
      '--json',
      errorPath,
      '--quiet',
    ])
    expect(errorCode).toBe(0)
    const errorPayload = JSON.parse(readFileSync(errorPath, 'utf8')) as {
      candidates: Array<{ ok: boolean; error?: string; signals?: Record<string, number> }>
    }
    expect(errorPayload.candidates[0].ok).toBe(true)
    expect(errorPayload.candidates[1].ok).toBe(false)
    expect(errorPayload.candidates[1].error).toContain('缩放')
  })
})
