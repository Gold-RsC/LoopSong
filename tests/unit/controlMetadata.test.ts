import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { runSimulationCli } from '../../src/cli/simulate'
import { hydrateBuiltinProject } from '../../src/components/hydrate'
import { decodeProject, encodeProject, ProjectFormatError } from '../../src/schema/project'

let workDir = ''

function rawProject(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    version: 1,
    meta: {
      name: '控制展示测试',
      createdAt: '2026-12-20T00:00:00.000Z',
      updatedAt: '2026-12-20T00:00:00.000Z',
    },
    global: { tickRate: 1000, mode: 'realtime' },
    presentation: {
      mode: 'control-flow',
      title: '电压外环控制展示',
      description: '参考 → 误差 → PI → 限幅',
    },
    signals: {
      Uo: 'gain.y',
      duty: 'gain.y',
    },
    blocks: [
      {
        id: 'src',
        type: 'constant',
        name: '参考',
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
      metrics: [{ id: 'final', type: 'final', signal: 'Uo', min: 6, max: 6 }],
    },
    ...extra,
  }
}

function writeProject(project: Record<string, unknown>): string {
  if (workDir) {
    rmSync(workDir, { recursive: true, force: true })
  }
  workDir = mkdtempSync(join(tmpdir(), 'loopsong-control-meta-'))
  const path = join(workDir, 'project.json')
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

describe('展示模式与信号别名 schema', () => {
  it('decode / encode 往返保留 presentation / signals / testbench', () => {
    const decoded = decodeProject(JSON.stringify(rawProject()))
    expect(decoded.presentation).toEqual({
      mode: 'control-flow',
      title: '电压外环控制展示',
      description: '参考 → 误差 → PI → 限幅',
    })
    expect(decoded.signals).toEqual({ Uo: 'gain.y', duty: 'gain.y' })
    expect(decoded.testbench?.metrics[0].id).toBe('final')

    const hydrated = hydrateBuiltinProject(decoded)
    expect(hydrated.presentation).toEqual(decoded.presentation)
    expect(hydrated.signals).toEqual(decoded.signals)
    expect(hydrated.testbench).toEqual(decoded.testbench)

    const roundTripped = decodeProject(encodeProject(hydrated))
    expect(roundTripped.presentation).toEqual(decoded.presentation)
    expect(roundTripped.signals).toEqual(decoded.signals)
    expect(roundTripped.testbench).toEqual(decoded.testbench)
  })

  it('忽略旧工程遗留的 groups / group / role / comment 元数据', () => {
    const legacy = rawProject({
      groups: [{ id: 'loop', label: '控制回路', color: '#4ea8ff' }],
      blocks: [
        {
          id: 'src',
          type: 'constant',
          name: '参考',
          position: { x: 0, y: 0 },
          params: { value: 2 },
          constexpr: true,
          role: 'reference',
          comment: '旧注释',
          group: 'loop',
        },
        {
          id: 'gain',
          type: 'gain',
          name: '增益',
          position: { x: 260, y: 0 },
          params: { k: 3 },
          role: 'controller',
          comment: 'Kp = 3',
          group: 'loop',
        },
      ],
    })
    const decoded = decodeProject(JSON.stringify(legacy))
    expect('groups' in decoded).toBe(false)
    expect(decoded.blocks[0]).not.toHaveProperty('group')
    expect(decoded.blocks[0]).not.toHaveProperty('role')
    expect(decoded.blocks[0]).not.toHaveProperty('comment')
    const roundTripped = decodeProject(encodeProject(hydrateBuiltinProject(decoded)))
    expect('groups' in roundTripped).toBe(false)
    expect(roundTripped.blocks[1]).not.toHaveProperty('group')
  })

  it('组件 presentation 往返保留并拒绝非法值', () => {
    const raw = rawProject({
      components: [
        {
          id: 'ctrl',
          name: '控制组件',
          description: '',
          presentation: 'group',
          inputs: [],
          outputs: [],
          params: [],
          blocks: [
            {
              id: 'inner',
              type: 'gain',
              name: '内增益',
              position: { x: 0, y: 0 },
              params: { k: 1 },
            },
          ],
          connections: [],
        },
      ],
    })
    const decoded = decodeProject(JSON.stringify(raw))
    expect(decoded.components[0].presentation).toBe('group')
    const roundTripped = decodeProject(encodeProject(hydrateBuiltinProject(decoded)))
    expect(roundTripped.components[0].presentation).toBe('group')

    const bad = rawProject({
      components: [
        {
          id: 'ctrl',
          name: '控制组件',
          description: '',
          presentation: 'dialog',
          inputs: [],
          outputs: [],
          params: [],
          blocks: [],
          connections: [],
        },
      ],
    })
    expect(() => decodeProject(JSON.stringify(bad))).toThrow(ProjectFormatError)
  })
})

describe('信号别名解析', () => {
  it('CLI --signal 支持别名并输出规范化信号键', async () => {
    const projectPath = writeProject(rawProject())
    const jsonPath = join(workDir, 'alias-summary.json')
    const code = await runSimulationCli([
      '-p',
      projectPath,
      '-n',
      '3',
      '--signal',
      'Uo',
      '--summary',
      '--json',
      jsonPath,
      '--quiet',
    ])
    expect(code).toBe(0)
    const payload = JSON.parse(readFileSync(jsonPath, 'utf8')) as {
      signals: Record<string, number>
      measurements: Record<string, { max: number }>
    }
    expect(payload.signals['gain.y']).toBe(6)
    expect(payload.measurements['gain.y'].max).toBe(6)
  })

  it('testbench 指标可引用别名并记录 resolvedSignal', async () => {
    const projectPath = writeProject(rawProject())
    const jsonPath = join(workDir, 'alias-eval.json')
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
        metrics: Array<{ signal: string; resolvedSignal?: string; value: number; passed: boolean }>
      }>
    }
    expect(payload.passed).toBe(true)
    expect(payload.scenarios[0].metrics[0]).toMatchObject({
      signal: 'Uo',
      resolvedSignal: 'gain.y',
      value: 6,
      passed: true,
    })
  })
})
