import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { runSimulationCli } from '../../src/cli/simulate'

let workDir = ''

function createProject(): string {
  workDir = mkdtempSync(join(tmpdir(), 'loopsong-cli-'))
  const path = join(workDir, 'project.json')
  const project = {
    version: 1,
    meta: {
      name: 'CLI 测试',
      createdAt: '2026-12-14T00:00:00.000Z',
      updatedAt: '2026-12-14T00:00:00.000Z',
    },
    global: { tickRate: 20000, mode: 'max' },
    blocks: [
      {
        id: 'src',
        type: 'constant',
        name: '输入',
        position: { x: 0, y: 0 },
        params: { value: 2 },
        trigger: { period: 1, offset: 0, priority: 0 },
        constexpr: true,
      },
      {
        id: 'gain',
        type: 'gain',
        name: '增益',
        position: { x: 200, y: 0 },
        params: { k: 3 },
        trigger: { period: 1, offset: 0, priority: 0 },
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
        trigger: { period: 1, offset: 0, priority: 0 },
      },
    ],
    connections: [
      { id: 'c1', from: { blockId: 'src', port: 'v' }, to: { blockId: 'gain', port: 'u' } },
      { id: 'c2', from: { blockId: 'gain', port: 'y' }, to: { blockId: 'scope', port: 'ch1' } },
    ],
    components: [],
  }
  writeFileSync(path, JSON.stringify(project), 'utf8')
  return path
}

afterEach(() => {
  if (workDir) {
    rmSync(workDir, { recursive: true, force: true })
    workDir = ''
  }
})

describe('命令行仿真', () => {
  it('按 tick 运行并导出 CSV / JSON', async () => {
    const projectPath = createProject()
    const csvPath = join(workDir, 'out.csv')
    const jsonPath = join(workDir, 'out.json')
    const code = await runSimulationCli([
      '-p',
      projectPath,
      '-n',
      '5',
      '--signal',
      'gain.y',
      '--csv',
      csvPath,
      '--json',
      jsonPath,
      '--quiet',
    ])
    expect(code).toBe(0)
    const rows = readFileSync(csvPath, 'utf8').trim().split(/\r?\n/)
    expect(rows[0]).toBe('tick,time,gain.y')
    expect(rows).toHaveLength(6)
    const result = JSON.parse(readFileSync(jsonPath, 'utf8')) as {
      tick: number
      signals: Record<string, number>
    }
    expect(result.tick).toBe(5)
    expect(result.signals['gain.y']).toBe(6)
  })

  it('按秒换算 tick，并可用 --set 覆盖参数', async () => {
    const projectPath = createProject()
    const jsonPath = join(workDir, 'seconds.json')
    const code = await runSimulationCli([
      '-p',
      projectPath,
      '-s',
      '0.001',
      '--set',
      'gain.k=5',
      '--signal',
      'gain.y',
      '--json',
      jsonPath,
      '--quiet',
    ])
    expect(code).toBe(0)
    const result = JSON.parse(readFileSync(jsonPath, 'utf8')) as {
      tick: number
      signals: Record<string, number>
    }
    expect(result.tick).toBe(20)
    expect(result.signals['gain.y']).toBe(10)
  })

  it('默认使用示波器通道源作为 CSV 信号', async () => {
    const projectPath = createProject()
    const csvPath = join(workDir, 'scope.csv')
    const code = await runSimulationCli(['-p', projectPath, '-n', '3', '--csv', csvPath, '--quiet'])
    expect(code).toBe(0)
    const rows = readFileSync(csvPath, 'utf8').trim().split(/\r?\n/)
    expect(rows[0]).toBe('tick,time,gain.y')
    expect(rows).toHaveLength(4)
  })

  it('布局审计能通过规范工程并发现重叠节点', async () => {
    const projectPath = createProject()
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => undefined)
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    expect(await runSimulationCli(['-p', projectPath, '--audit-layout', '--quiet'])).toBe(0)

    const project = JSON.parse(readFileSync(projectPath, 'utf8')) as {
      blocks: { id: string; position: { x: number; y: number } }[]
    }
    const gain = project.blocks.find((block) => block.id === 'gain')
    const source = project.blocks.find((block) => block.id === 'src')
    if (!gain || !source) {
      throw new Error('测试工程缺少块')
    }
    gain.position = { ...source.position }
    writeFileSync(projectPath, JSON.stringify(project), 'utf8')
    expect(await runSimulationCli(['-p', projectPath, '--audit-layout', '--quiet'])).toBe(1)
    logSpy.mockRestore()
    errorSpy.mockRestore()
  })

  it('缺少 --project 时返回用法错误', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const code = await runSimulationCli([])
    errorSpy.mockRestore()
    expect(code).toBe(2)
  })
})
