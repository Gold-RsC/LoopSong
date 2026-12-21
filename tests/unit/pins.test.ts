import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { runSimulationCli } from '../../src/cli/simulate'
import { auditProjectPins, formatPinIssue } from '../../src/schema/pins'
import type { ComponentDefinition, Project } from '../../src/schema/project'

let workDir = ''

function baseMeta(): Project['meta'] {
  return {
    name: '空引脚测试',
    createdAt: '2026-12-21T00:00:00.000Z',
    updatedAt: '2026-12-21T00:00:00.000Z',
  }
}

function componentDefinition(): ComponentDefinition {
  return {
    id: 'mycomp',
    name: '我的组件',
    description: '',
    inputs: [
      { id: 'in_req', label: '必需输入' },
      { id: 'in_opt', label: '可选输入', optional: true },
    ],
    outputs: [{ id: 'out1', label: '输出' }],
    params: [{ id: 'k', label: 'K', kind: 'number', defaultValue: 1 }],
    blocks: [
      {
        id: 'ci',
        type: 'componentInput',
        name: '输入接口',
        position: { x: 0, y: 0 },
        params: { portId: 'in_req' },
      },
      {
        id: 'co',
        type: 'componentOutput',
        name: '输出接口',
        position: { x: 200, y: 0 },
        params: { portId: 'out1' },
      },
      {
        id: 'cp',
        type: 'componentParam',
        name: '参数源',
        position: { x: 0, y: 120 },
        params: { paramId: 'k' },
      },
      {
        id: 'g',
        type: 'gain',
        name: '内部增益',
        position: { x: 200, y: 120 },
        params: { k: { $param: 'k' } },
      },
    ],
    connections: [],
  }
}

function rawProject(blocks: Project['blocks'], connections: Project['connections']): Project {
  return {
    version: 1,
    meta: baseMeta(),
    global: { tickRate: 1000, mode: 'max' },
    blocks,
    connections,
    components: [componentDefinition()],
  }
}

function fixtureProject(): Project {
  return rawProject(
    [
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
        id: 'probe',
        type: 'probe',
        name: '探针',
        position: { x: 400, y: 0 },
        params: { decimals: 3 },
      },
      {
        id: 'scope',
        type: 'scope',
        name: '示波器',
        position: { x: 400, y: 160 },
        params: {
          bufferSize: 1000,
          timeWindow: 0.02,
          triggerMode: 'auto',
          triggerEdge: 'rising',
          triggerLevel: 0,
          triggerSource: '',
          triggerHoldoff: 0,
          triggerPreFraction: 0.3,
        },
      },
      {
        id: 'func',
        type: 'functionCall',
        name: 'PI',
        position: { x: 0, y: 200 },
        params: { moduleId: 'builtin.module.pi', method: 'update', instanceId: 'default' },
      },
      {
        id: 'comp_1',
        type: 'component',
        name: '组件实例',
        position: { x: 0, y: 360 },
        params: { componentId: 'mycomp', k: 1, in_req: 1 },
        inputValues: { in_req: 1 },
      },
    ],
    [
      { id: 'c1', from: { blockId: 'src', port: 'v' }, to: { blockId: 'gain', port: 'u' } },
      { id: 'c2', from: { blockId: 'gain', port: 'y' }, to: { blockId: 'probe', port: 'u' } },
    ],
  )
}

function workPath(name: string): string {
  if (!workDir) {
    workDir = mkdtempSync(join(tmpdir(), 'loopsong-pins-'))
  }
  return join(workDir, name)
}

function writeProject(project: Record<string, unknown>, name = 'project.json'): string {
  const path = workPath(name)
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

describe('空引脚检查核心', () => {
  it('区分必需输入缺失、可选输入未连接与未使用输出，并跳过系统 / 示波器正常空引脚', () => {
    const result = auditProjectPins(fixtureProject())
    expect(result.ok).toBe(false)
    expect(result.summary.errors).toBe(4)
    expect(result.summary.warnings).toBe(6)
    expect(result.summary.total).toBe(10)
    expect(result.summary.unconnectedInputs).toBe(5)
    expect(result.summary.unconnectedOutputs).toBe(5)

    const keys = result.pins.map(
      (pin) =>
        `${pin.scopeKind}:${pin.componentId ?? ''}:${pin.blockId}:${pin.direction}:${pin.portId}:${pin.severity}`,
    )
    expect(keys).toContain('project::func:input:now:error')
    expect(keys).toContain('project::func:input:target:error')
    expect(keys).toContain('project::func:output:out:warning')
    expect(keys).toContain('project::comp_1:input:in_opt:warning')
    expect(keys).toContain('project::comp_1:output:out1:warning')
    expect(keys).not.toContain('project::comp_1:input:in_req:error')
    expect(keys).toContain('component:mycomp:co:input:u:error')
    expect(keys).toContain('component:mycomp:ci:output:y:warning')
    expect(keys).toContain('component:mycomp:cp:output:v:warning')
    expect(keys).toContain('component:mycomp:g:input:u:error')
    expect(keys).toContain('component:mycomp:g:output:y:warning')

    // 系统可选触发端口、示波器可选通道与已连接的引脚不报告。
    expect(result.pins.some((pin) => pin.portId === '__trigger')).toBe(false)
    expect(result.pins.some((pin) => pin.portId === '__done')).toBe(false)
    expect(result.pins.some((pin) => pin.blockId === 'scope')).toBe(false)
    expect(result.pins.some((pin) => pin.blockId === 'gain')).toBe(false)
    expect(formatPinIssue(result.pins[0])).toContain('[工程「空引脚测试」]')
  })

  it('跳过内置组件定义内部图', () => {
    const project = rawProject(
      [
        {
          id: 'src',
          type: 'constant',
          name: '输入',
          position: { x: 0, y: 0 },
          params: { value: 1 },
          constexpr: true,
        },
        {
          id: 'pi',
          type: 'component',
          name: 'PI',
          position: { x: 200, y: 0 },
          params: { componentId: 'builtin.diansai-pi' },
          inputValues: { y: 0 },
        },
      ],
      [{ id: 'c1', from: { blockId: 'src', port: 'v' }, to: { blockId: 'pi', port: 'r' } }],
    )
    project.components = []
    project.components.push({
      id: 'builtin.diansai-pi',
      name: 'PI 控制器',
      description: '',
      inputs: [{ id: 'r', label: 'r' }],
      outputs: [{ id: 'u', label: 'u' }],
      params: [],
      blocks: [
        {
          id: 'internal',
          type: 'gain',
          name: '内部块',
          position: { x: 0, y: 0 },
          params: { k: 1 },
        },
      ],
      connections: [],
    })
    const result = auditProjectPins(project)
    expect(result.pins.some((pin) => pin.componentId === 'builtin.diansai-pi')).toBe(false)
    expect(result.pins.some((pin) => pin.blockId === 'src')).toBe(false)
    // 组件实例未连接输出 u 属于工程层提醒。
    expect(result.pins).toEqual([
      expect.objectContaining({
        scopeKind: 'project',
        blockId: 'pi',
        direction: 'output',
        portId: 'u',
        severity: 'warning',
      }),
    ])
  })

  it('strict 下提醒也会导致不通过', () => {
    const project = rawProject(
      [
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
      ],
      [{ id: 'c1', from: { blockId: 'src', port: 'v' }, to: { blockId: 'gain', port: 'u' } }],
    )
    project.components = []
    const normal = auditProjectPins(project)
    expect(normal.ok).toBe(true)
    expect(normal.summary).toEqual({
      total: 1,
      errors: 0,
      warnings: 1,
      unconnectedInputs: 0,
      unconnectedOutputs: 1,
    })
    expect(auditProjectPins(project, { strict: true }).ok).toBe(false)
  })
})

describe('check pins 命令行', () => {
  it('支持 JSON 输出、返回码与 --strict', async () => {
    const path = writeProject({
      version: 1,
      meta: baseMeta(),
      global: { tickRate: 1000, mode: 'max' },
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
      ],
      connections: [
        { id: 'c1', from: { blockId: 'src', port: 'v' }, to: { blockId: 'gain', port: 'u' } },
      ],
      components: [],
    })
    const jsonPath = workPath('pins.json')
    expect(
      await runSimulationCli(['check', 'pins', '-p', path, '--json', jsonPath, '--quiet']),
    ).toBe(0)
    const payload = JSON.parse(readFileSync(jsonPath, 'utf8')) as {
      ok: boolean
      strict: boolean
      summary: { warnings: number; unconnectedOutputs: number }
      pins: Array<{ blockId: string; portId: string; direction: string; severity: string }>
    }
    expect(payload.ok).toBe(true)
    expect(payload.strict).toBe(false)
    expect(payload.summary.warnings).toBe(1)
    expect(payload.summary.unconnectedOutputs).toBe(1)
    expect(payload.pins).toEqual([
      expect.objectContaining({
        blockId: 'gain',
        portId: 'y',
        direction: 'output',
        severity: 'warning',
      }),
    ])

    expect(await runSimulationCli(['check', 'pins', '-p', path, '--strict', '--quiet'])).toBe(1)

    const errorPath = writeProject(
      {
        version: 1,
        meta: baseMeta(),
        global: { tickRate: 1000, mode: 'max' },
        blocks: [
          {
            id: 'gain',
            type: 'gain',
            name: '孤立增益',
            position: { x: 0, y: 0 },
            params: { k: 2 },
          },
        ],
        connections: [],
        components: [],
      },
      'error.json',
    )
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => undefined)
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    expect(await runSimulationCli(['check', 'pins', '-p', errorPath, '--quiet'])).toBe(1)
    const printed = JSON.parse(logSpy.mock.calls.flat().join('\n')) as {
      ok: boolean
      summary: { errors: number }
    }
    expect(printed.ok).toBe(false)
    expect(printed.summary.errors).toBe(1)
    logSpy.mockRestore()
    errorSpy.mockRestore()
  })

  it('提供 check pins 帮助并拒绝与其他命令混用 --strict', async () => {
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => undefined)
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    expect(await runSimulationCli(['check', 'pins', '--help'])).toBe(0)
    expect(logSpy.mock.calls.flat().join('\n')).toContain('check pins')
    expect(logSpy.mock.calls.flat().join('\n')).toContain('--strict')
    logSpy.mockClear()
    expect(await runSimulationCli(['check', '--help'])).toBe(0)
    expect(logSpy.mock.calls.flat().join('\n')).toContain('check pins')
    expect(await runSimulationCli(['check', 'pins', '-p', 'missing.json', '--strict'])).toBe(1)
    expect(errorSpy).toHaveBeenCalled()
    logSpy.mockRestore()
    errorSpy.mockRestore()

    const path = writeProject({
      version: 1,
      meta: baseMeta(),
      global: { tickRate: 1000, mode: 'max' },
      blocks: [],
      connections: [],
      components: [],
    })
    const parseError = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    expect(await runSimulationCli(['check', 'validate', '-p', path, '--strict'])).toBe(2)
    parseError.mockRestore()
  })
})
