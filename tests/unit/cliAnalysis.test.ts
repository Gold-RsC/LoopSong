import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { runSimulationCli } from '../../src/cli/simulate'

let workDir = ''

function writeProject(project: Record<string, unknown>): string {
  workDir = mkdtempSync(join(tmpdir(), 'loopsong-cli-analysis-'))
  const path = join(workDir, 'project.json')
  writeFileSync(path, JSON.stringify(project), 'utf8')
  return path
}

function baseProject(blocks: unknown[], connections: unknown[]): Record<string, unknown> {
  return {
    version: 1,
    meta: {
      name: '分析测试',
      createdAt: '2026-12-20T00:00:00.000Z',
      updatedAt: '2026-12-20T00:00:00.000Z',
    },
    global: { tickRate: 20000, mode: 'max' },
    blocks,
    connections,
    components: [],
  }
}

function constant(id: string, value: number) {
  return {
    id,
    type: 'constant',
    name: id,
    position: { x: 0, y: 0 },
    params: { value },
    constexpr: true,
  }
}

function connection(id: string, from: [string, string], to: [string, string]) {
  return { id, from: { blockId: from[0], port: from[1] }, to: { blockId: to[0], port: to[1] } }
}

afterEach(() => {
  if (workDir) {
    rmSync(workDir, { recursive: true, force: true })
    workDir = ''
  }
  vi.restoreAllMocks()
})

describe('命令行测量摘要', () => {
  it('--summary 输出信号统计并保留最终值', async () => {
    const projectPath = writeProject(
      baseProject(
        [
          constant('src', 2),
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
        [
          connection('c1', ['src', 'v'], ['gain', 'u']),
          connection('c2', ['gain', 'y'], ['scope', 'ch1']),
        ],
      ),
    )
    const jsonPath = join(workDir, 'summary.json')
    const code = await runSimulationCli([
      '-p',
      projectPath,
      '-n',
      '5',
      '--signal',
      'gain.y',
      '--summary',
      '--json',
      jsonPath,
      '--quiet',
    ])
    expect(code).toBe(0)
    const payload = JSON.parse(readFileSync(jsonPath, 'utf8')) as {
      signals: Record<string, number>
      measurements: Record<string, Record<string, number | null>>
    }
    expect(payload.signals['gain.y']).toBe(6)
    const summary = payload.measurements['gain.y']
    expect(summary).toMatchObject({
      min: 6,
      max: 6,
      peakToPeak: 0,
      mean: 6,
      rms: 6,
      first: 6,
      last: 6,
      change: 0,
      sampleCount: 5,
    })
    expect(summary.frequencyHz).toBeNull()
  })

  it('测量摘要能估计正弦频率与有效值', async () => {
    const projectPath = writeProject(
      baseProject(
        [
          {
            id: 'src',
            type: 'function',
            name: '正弦源',
            position: { x: 0, y: 0 },
            params: { waveform: 'sine', amplitude: 1, frequency: 50, phase: 0, offset: 0 },
          },
        ],
        [],
      ),
    )
    const jsonPath = join(workDir, 'sine.json')
    const code = await runSimulationCli([
      '-p',
      projectPath,
      '-s',
      '0.1',
      '--signal',
      'src.y',
      '--summary',
      '--json',
      jsonPath,
      '--quiet',
    ])
    expect(code).toBe(0)
    const payload = JSON.parse(readFileSync(jsonPath, 'utf8')) as {
      measurements: Record<string, { frequencyHz: number; rms: number; sampleCount: number }>
    }
    const summary = payload.measurements['src.y']
    expect(summary.frequencyHz).toBeCloseTo(50, 1)
    expect(summary.rms).toBeCloseTo(Math.SQRT1_2, 2)
    expect(summary.sampleCount).toBe(2000)
  })

  it('--summary --quiet 且未给 --json 时把 JSON 打印到标准输出', async () => {
    const projectPath = writeProject(baseProject([constant('src', 4)], []))
    const logs: string[] = []
    vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => {
      logs.push(args.map(String).join(' '))
    })
    const code = await runSimulationCli([
      '-p',
      projectPath,
      '-n',
      '2',
      '--signal',
      'src.v',
      '--summary',
      '--quiet',
    ])
    expect(code).toBe(0)
    const payload = JSON.parse(logs.join('\n')) as {
      tick: number
      measurements: Record<string, { max: number }>
    }
    expect(payload.tick).toBe(2)
    expect(payload.measurements['src.v'].max).toBe(4)
  })
})

describe('命令行 --trace 运行诊断', () => {
  it('导出执行顺序、冻结原因、饱和与近零除事件及指定 tick 快照', async () => {
    const projectPath = writeProject(
      baseProject(
        [
          constant('one', 1),
          constant('five', 5),
          constant('zero', 0),
          {
            id: 'clk',
            type: 'triggerClock',
            name: '周期触发',
            position: { x: 0, y: 100 },
            params: { period: 2, offset: 0 },
          },
          {
            id: 'acc',
            type: 'accumulator',
            name: '累加器',
            position: { x: 200, y: 100 },
            params: { initial: 0 },
          },
          {
            id: 'sat',
            type: 'saturation',
            name: '限幅',
            position: { x: 200, y: 0 },
            params: { min: -1, max: 1 },
          },
          {
            id: 'div',
            type: 'divide',
            name: '除法',
            position: { x: 200, y: 200 },
            params: {},
          },
        ],
        [
          connection('c1', ['one', 'v'], ['acc', 'x']),
          connection('c2', ['clk', 'trig'], ['acc', '__trigger']),
          connection('c3', ['five', 'v'], ['sat', 'u']),
          connection('c4', ['five', 'v'], ['div', 'a']),
          connection('c5', ['zero', 'v'], ['div', 'b']),
        ],
      ),
    )
    const jsonPath = join(workDir, 'run.json')
    const tracePath = join(workDir, 'trace.json')
    const code = await runSimulationCli([
      '-p',
      projectPath,
      '-n',
      '3',
      '--signal',
      'acc.y',
      '--json',
      jsonPath,
      '--trace',
      tracePath,
      '--trace-tick',
      '1',
      '--quiet',
    ])
    expect(code).toBe(0)
    const run = JSON.parse(readFileSync(jsonPath, 'utf8')) as {
      tick: number
      signals: Record<string, number>
    }
    expect(run.tick).toBe(3)
    expect(run.signals['acc.y']).toBe(2)

    const trace = JSON.parse(readFileSync(tracePath, 'utf8')) as {
      tickRate: number
      ticksCompleted: number
      executionOrder: Array<{ id: string; order: number }>
      constexprBlocks: Array<{ id: string }>
      blocks: Record<
        string,
        {
          executions: number
          frozenCount: number
          firstFrozen?: {
            tick: number
            gateValues: Array<{ signal: string | null; value: number }>
          }
          saturation: { count: number; first?: { tick: number; input: number; output: number } }
          nearZeroDivisor: { count: number; first?: { tick: number; denominator: number } }
        }
      >
      events: Array<Record<string, unknown>>
      tickSnapshots: Record<
        string,
        Array<{
          blockId: string
          executed: boolean
          frozen: boolean
          reason?: string
          gateValues: Array<{ signal: string | null; value: number }>
          inputs: Record<string, number> | null
          outputs: Record<string, number>
        }>
      >
    }
    expect(trace.tickRate).toBe(20000)
    expect(trace.ticksCompleted).toBe(3)
    expect(trace.executionOrder.map((entry) => entry.id)).toContain('acc')
    expect(trace.executionOrder.map((entry) => entry.id)).not.toContain('one')
    expect(trace.constexprBlocks.map((entry) => entry.id)).toEqual(
      expect.arrayContaining(['one', 'five', 'zero']),
    )

    const acc = trace.blocks.acc
    expect(acc.executions).toBe(2)
    expect(acc.frozenCount).toBe(1)
    expect(acc.firstFrozen?.tick).toBe(1)
    expect(acc.firstFrozen?.gateValues[0]).toMatchObject({ signal: 'clk.trig', value: 0 })

    const sat = trace.blocks.sat
    expect(sat.saturation.count).toBe(3)
    expect(sat.saturation.first).toMatchObject({ tick: 0, input: 5, output: 1 })
    const div = trace.blocks.div
    expect(div.nearZeroDivisor.count).toBe(3)
    expect(div.nearZeroDivisor.first).toMatchObject({ tick: 0, denominator: 0 })

    const eventKinds = trace.events.map((event) => `${String(event.kind)}:${String(event.blockId)}`)
    expect(eventKinds).toContain('frozen:acc')
    expect(eventKinds).toContain('saturation:sat')
    expect(eventKinds).toContain('nearZeroDivisor:div')

    const snapshot = trace.tickSnapshots['1']
    const accSnapshot = snapshot.find((entry) => entry.blockId === 'acc')
    expect(accSnapshot).toMatchObject({
      executed: false,
      frozen: true,
      reason: 'trigger-low',
      inputs: null,
    })
    expect(accSnapshot?.gateValues[0]).toMatchObject({ signal: 'clk.trig', value: 0 })
    const clkSnapshot = snapshot.find((entry) => entry.blockId === 'clk')
    expect(clkSnapshot?.executed).toBe(true)
    expect(clkSnapshot?.outputs.trig).toBe(0)
  })

  it('运行出错时仍写出 trace，并包含首次错误与运行错误事件', async () => {
    const projectPath = writeProject(
      baseProject(
        [
          constant('big', 1e308),
          constant('ten', 10),
          {
            id: 'mul',
            type: 'multiply',
            name: '乘法',
            position: { x: 200, y: 0 },
            params: {},
          },
        ],
        [
          connection('c1', ['big', 'v'], ['mul', 'a']),
          connection('c2', ['ten', 'v'], ['mul', 'b']),
        ],
      ),
    )
    const tracePath = join(workDir, 'error-trace.json')
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const code = await runSimulationCli([
      '-p',
      projectPath,
      '-n',
      '5',
      '--trace',
      tracePath,
      '--quiet',
    ])
    expect(code).toBe(1)
    errorSpy.mockRestore()
    const trace = JSON.parse(readFileSync(tracePath, 'utf8')) as {
      ticksCompleted: number
      runtimeError?: { message: string; details?: { blockId?: string; tick?: number } }
      events: Array<{ kind: string; blockId?: string; message?: string }>
    }
    expect(trace.ticksCompleted).toBe(0)
    expect(trace.runtimeError?.details?.blockId).toBe('mul')
    expect(trace.runtimeError?.message).toContain('乘法')
    const errorEvent = trace.events.find((event) => event.kind === 'runtimeError')
    expect(errorEvent).toMatchObject({ kind: 'runtimeError', blockId: 'mul', tick: 0 })
  })
})
