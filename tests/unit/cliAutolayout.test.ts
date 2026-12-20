import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { runSimulationCli } from '../../src/cli/simulate'

let workDir = ''

function workPath(name: string): string {
  if (!workDir) {
    workDir = mkdtempSync(join(tmpdir(), 'loopsong-cli-autolayout-'))
  }
  return join(workDir, name)
}

function projectWith(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    version: 1,
    meta: {
      name: '自动布局测试',
      createdAt: '2026-12-20T00:00:00.000Z',
      updatedAt: '2026-12-20T00:00:00.000Z',
    },
    global: { tickRate: 1000, mode: 'realtime' },
    components: [
      {
        id: 'inner_group',
        name: '分组组件',
        description: '',
        presentation: 'group',
        inputs: [{ id: 'x', label: 'x' }],
        outputs: [{ id: 'y', label: 'y' }],
        params: [],
        blocks: [
          {
            id: 'in_x',
            type: 'componentInput',
            name: '输入 x',
            position: { x: 0, y: 0 },
            params: { portId: 'x' },
          },
          {
            id: 'gain',
            type: 'gain',
            name: '内部增益',
            position: { x: 0, y: 0 },
            params: { k: 2 },
          },
          {
            id: 'out_y',
            type: 'componentOutput',
            name: '输出 y',
            position: { x: 0, y: 0 },
            params: { portId: 'y' },
          },
        ],
        connections: [
          { id: 'c1', from: { blockId: 'in_x', port: 'y' }, to: { blockId: 'gain', port: 'u' } },
          { id: 'c2', from: { blockId: 'gain', port: 'y' }, to: { blockId: 'out_y', port: 'u' } },
        ],
      },
    ],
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
        id: 'cg_1',
        type: 'component',
        name: '分组组件',
        position: { x: 0, y: 0 },
        params: { componentId: 'inner_group' },
      },
      {
        id: 'scope',
        type: 'scope',
        name: '示波器',
        position: { x: 0, y: 0 },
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
      { id: 'c1', from: { blockId: 'src', port: 'v' }, to: { blockId: 'cg_1', port: 'x' } },
      { id: 'c2', from: { blockId: 'cg_1', port: 'y' }, to: { blockId: 'scope', port: 'ch1' } },
    ],
    ...overrides,
  }
}

afterEach(() => {
  if (workDir) {
    rmSync(workDir, { recursive: true, force: true })
    workDir = ''
  }
  vi.restoreAllMocks()
})

describe('check autolayout 命令', () => {
  it('自动布局顶层与组件内部节点并写出工程，布局审计通过', async () => {
    const inputPath = workPath('overlap.json')
    writeFileSync(inputPath, JSON.stringify(projectWith()), 'utf8')
    const outPath = workPath('laid-out.json')

    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => undefined)
    expect(await runSimulationCli(['check', 'layout', '-p', inputPath, '--quiet'])).toBe(1)
    expect(
      await runSimulationCli(['check', 'autolayout', '-p', inputPath, '--out', outPath, '--quiet']),
    ).toBe(0)
    errorSpy.mockClear()
    logSpy.mockClear()
    const layoutCode = await runSimulationCli(['check', 'layout', '-p', outPath, '--quiet'])
    expect(layoutCode, JSON.stringify({ err: errorSpy.mock.calls, log: logSpy.mock.calls })).toBe(0)
    errorSpy.mockRestore()
    logSpy.mockRestore()

    const output = JSON.parse(readFileSync(outPath, 'utf8')) as {
      blocks: Array<{ id: string; position: { x: number; y: number } }>
      components: Array<{ blocks: Array<{ id: string; position: { x: number; y: number } }> }>
    }
    const topPositions = new Set(
      output.blocks.map((block) => `${block.position.x},${block.position.y}`),
    )
    expect(topPositions.size).toBe(output.blocks.length)
    const innerPositions = new Set(
      output.components[0].blocks.map((block) => `${block.position.x},${block.position.y}`),
    )
    expect(innerPositions.size).toBe(output.components[0].blocks.length)

    // 原文件保持不变
    const original = JSON.parse(readFileSync(inputPath, 'utf8')) as {
      blocks: Array<{ position: { x: number; y: number } }>
    }
    expect(original.blocks.every((block) => block.position.x === 0 && block.position.y === 0)).toBe(
      true,
    )
    logSpy.mockRestore()
  })

  it('支持 --write 原地写回与标准输出 JSON', async () => {
    const inputPath = workPath('write.json')
    writeFileSync(inputPath, JSON.stringify(projectWith()), 'utf8')
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => undefined)
    expect(
      await runSimulationCli(['check', 'autolayout', '-p', inputPath, '--write', '--quiet']),
    ).toBe(0)
    const written = JSON.parse(readFileSync(inputPath, 'utf8')) as {
      blocks: Array<{ position: { x: number; y: number } }>
    }
    expect(written.blocks.some((block) => block.position.x !== 0 || block.position.y !== 0)).toBe(
      true,
    )

    const stdoutPath = workPath('stdout.json')
    writeFileSync(stdoutPath, JSON.stringify(projectWith()), 'utf8')
    logSpy.mockClear()
    expect(await runSimulationCli(['check', 'autolayout', '-p', stdoutPath])).toBe(0)
    const printed = JSON.parse(logSpy.mock.calls.flat().join('\n')) as {
      blocks: Array<{ position: { x: number; y: number } }>
    }
    expect(printed.blocks.some((block) => block.position.x !== 0 || block.position.y !== 0)).toBe(
      true,
    )
    logSpy.mockRestore()
  })

  it('校验 --out / --write 的使用约束', async () => {
    const inputPath = workPath('usage.json')
    writeFileSync(inputPath, JSON.stringify(projectWith()), 'utf8')
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    expect(
      await runSimulationCli([
        'check',
        'autolayout',
        '-p',
        inputPath,
        '--out',
        'a.json',
        '--write',
      ]),
    ).toBe(2)
    expect(
      await runSimulationCli(['check', 'validate', '-p', inputPath, '--write', '--quiet']),
    ).toBe(2)
    errorSpy.mockRestore()
  })
})
