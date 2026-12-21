import { describe, expect, it } from 'vitest'
import { builtinComponents } from '../../src/components/presets'
import { collectComponentDependencies } from '../../src/components/definitions'
import { compileProject } from '../../src/engine/compile'
import type { Simulation } from '../../src/engine/simulation'
import type { BlockInstance, Connection, Project } from '../../src/schema/project'

function block(id: string, type: string, params: Record<string, unknown> = {}): BlockInstance {
  return {
    id,
    type,
    name: id,
    position: { x: 0, y: 0 },
    params,
  }
}

function connection(id: string, from: [string, string], to: [string, string]): Connection {
  return { id, from: { blockId: from[0], port: from[1] }, to: { blockId: to[0], port: to[1] } }
}

function createSimulation(
  componentId: string,
  sources: Array<Record<string, unknown>>,
): Simulation {
  const preset = builtinComponents.find((entry) => entry.id === componentId)
  if (!preset) {
    throw new Error(`缺少组件 ${componentId}`)
  }
  const blocks: BlockInstance[] = []
  const connections: Connection[] = []
  preset.inputs.forEach((input, index) => {
    blocks.push(
      block(`src${index}`, 'function', {
        waveform: 'sine',
        amplitude: 1,
        frequency: 50,
        phase: 0,
        offset: 0,
        ...sources[index],
      }),
    )
    connections.push(connection(`c${index}`, [`src${index}`, 'y'], ['inst', input.id]))
  })
  blocks.push(block('inst', 'component', { componentId }))
  const project: Project = {
    version: 1,
    meta: { name: 'diansai', createdAt: '', updatedAt: '' },
    global: { tickRate: 20000, mode: 'max' },
    blocks,
    connections,
    components: collectComponentDependencies(preset, builtinComponents),
  }
  const { simulation, issues } = compileProject(project)
  if (!simulation) {
    throw new Error(issues.map((issue) => issue.message).join('; '))
  }
  return simulation
}

function output(simulation: Simulation, name: string): number {
  const block = simulation.blocks.find((entry) => entry.name === name)
  if (!block) {
    throw new Error(`缺少内部块 ${name}`)
  }
  return block.outputValues[0]
}

function run(
  componentId: string,
  sources: Array<Record<string, unknown>>,
  ticks: number,
): Simulation {
  const simulation = createSimulation(componentId, sources)
  simulation.advance(ticks)
  return simulation
}

describe('内置算法组件库', () => {
  it('按基础、滤波、测量、功率级与控制器分门别类', () => {
    const library = builtinComponents.filter((entry) => entry.libraryId?.startsWith('diansai-'))
    expect(library).toHaveLength(28)

    const groups: Record<string, { name: string; ids: string[] }> = {
      'diansai-base': {
        name: '基础',
        ids: ['builtin.diansai-sogi', 'builtin.diansai-soft-start'],
      },
      'diansai-filter': {
        name: '滤波',
        ids: [
          'builtin.diansai-lpf',
          'builtin.diansai-notch',
          'builtin.diansai-sliding',
          'builtin.diansai-kalman',
          'builtin.diansai-harmonic',
        ],
      },
      'diansai-measure': {
        name: '测量',
        ids: [
          'builtin.diansai-spll',
          'builtin.diansai-sin-analyzer',
          'builtin.diansai-power-meter',
          'builtin.diansai-dc-meter',
          'builtin.diansai-goertzel',
          'builtin.diansai-thd',
        ],
      },
      'diansai-power': {
        name: '功率级',
        ids: [
          'builtin.diansai-half-bridge-buck',
          'builtin.diansai-half-bridge-boost',
          'builtin.diansai-four-switch-buck-boost',
          'builtin.diansai-full-bridge-inverter',
        ],
      },
      'diansai-control': {
        name: '控制器',
        ids: [
          'builtin.diansai-p',
          'builtin.diansai-pi',
          'builtin.diansai-pd',
          'builtin.diansai-mppt',
          'builtin.diansai-spwm',
          'builtin.diansai-pid',
          'builtin.diansai-pr',
          'builtin.diansai-qpr',
          'builtin.diansai-protect',
          'builtin.diansai-cv-cc',
          'builtin.diansai-droop',
        ],
      },
    }
    for (const [libraryId, group] of Object.entries(groups)) {
      const entries = library.filter((entry) => entry.libraryId === libraryId)
      expect(entries.map((entry) => entry.id).sort()).toEqual([...group.ids].sort())
      for (const entry of entries) {
        expect(entry.libraryName).toBe(group.name)
        expect(entry.blocks.length).toBeGreaterThan(0)
        expect(entry.connections.length).toBeGreaterThan(0)
      }
    }

    for (const [id, count] of [
      ['builtin.diansai-spll', 1],
      ['builtin.diansai-sin-analyzer', 1],
      ['builtin.diansai-power-meter', 2],
    ] as const) {
      const entry = library.find((candidate) => candidate.id === id)
      const nested = entry?.blocks.filter(
        (block) =>
          block.type === 'component' && block.params.componentId === 'builtin.diansai-sogi',
      )
      expect(nested, id).toHaveLength(count)
      expect(entry?.blocks.some((block) => block.name.startsWith('SOGI ω'))).toBe(false)
    }

    const harmonic = library.find((entry) => entry.id === 'builtin.diansai-harmonic')
    expect(harmonic?.params.some((param) => param.id === 'q')).toBe(false)
    for (const id of ['builtin.diansai-sin-analyzer', 'builtin.diansai-power-meter']) {
      const entry = library.find((candidate) => candidate.id === id)
      expect(entry?.blocks.some((block) => block.type === 'saturation')).toBe(true)
      expect(entry?.blocks.some((block) => block.type === 'min')).toBe(false)
      expect(entry?.blocks.some((block) => block.type === 'max')).toBe(false)
    }
  })

  it('内置组件内部块与输出端口也已迁移类型和输入设定值', () => {
    const sinAnalyzer = builtinComponents.find(
      (entry) => entry.id === 'builtin.diansai-sin-analyzer',
    )
    expect(sinAnalyzer?.outputs.map((port) => `${port.id}:${port.label}:${port.kind ?? 'number'}`)).toEqual([
      'out1:rms:number',
      'out2:freq:number',
      'out3:amplitude:number',
      'out4:theta:number',
      'out5:rms_total:number',
      'out6:dc_offset:number',
      'out7:locked:bool',
      'out8:data_ready:trigger',
    ])
    const spwm = builtinComponents.find((entry) => entry.id === 'builtin.diansai-spwm')
    const saturation = spwm?.blocks.find((entry) => entry.type === 'saturation')
    expect(saturation?.inputValues).toBeDefined()
    expect(saturation?.params).not.toHaveProperty('min')
  })

  it('SOGI 组件输出等幅正交的 α / β 分量', () => {
    const simulation = run('builtin.diansai-sogi', [{}, { waveform: 'dc', amplitude: 50 }], 8000)
    const alpha = output(simulation, '输出 alpha')
    const beta = output(simulation, '输出 beta')
    expect(Math.hypot(alpha, beta)).toBeCloseTo(1, 2)
  })

  it('滑动平均与模板 filter/sliding 的 5 点窗口一致', () => {
    const simulation = run('builtin.diansai-sliding', [{ waveform: 'dc', amplitude: 1 }], 1)
    expect(output(simulation, '输出 out')).toBeCloseTo(0.2, 10)
    simulation.advance(99)
    expect(output(simulation, '输出 out')).toBeCloseTo(1, 10)
  })

  it('Kalman 滤波对常值输入收敛', () => {
    const simulation = run('builtin.diansai-kalman', [{ waveform: 'dc', amplitude: 1 }], 200)
    expect(output(simulation, '输出 out')).toBeGreaterThan(0.999)
  })

  it('谐波滤波器保留 50 Hz、抑制 100 Hz', () => {
    const measureRms = (frequency: number): number => {
      const simulation = run('builtin.diansai-harmonic', [{ frequency, amplitude: 1 }], 20000)
      let sum = 0
      const count = 4000
      for (let index = 0; index < count; index += 1) {
        simulation.advance(1)
        const value = output(simulation, '输出 out')
        sum += value * value
      }
      return Math.sqrt(sum / count)
    }

    expect(measureRms(50)).toBeCloseTo(Math.SQRT1_2, 2)
    expect(measureRms(100)).toBeLessThan(0.001)
  })

  it('SOGI 锁相环锁定 50 Hz 并输出单位正余弦', () => {
    const simulation = run('builtin.diansai-spll', [{}], 8000)
    const fo = output(simulation, '输出 fo')
    const theta = output(simulation, '输出 theta')
    const sin = output(simulation, '输出 sine')
    const cos = output(simulation, '输出 cosine')
    const uQ = output(simulation, '输出 u_Q')
    const uD = output(simulation, '输出 u_D')

    expect(fo).toBeCloseTo(50, 1)
    expect(theta).toBeGreaterThanOrEqual(0)
    expect(theta).toBeLessThan(Math.PI * 2)
    expect(sin * sin + cos * cos).toBeCloseTo(1, 5)
    expect(Math.abs(uQ)).toBeLessThan(0.01)
    expect(uD).toBeCloseTo(-1, 2)
  })

  it('正弦分析器输出基波 RMS、频率、幅值与真 RMS', () => {
    const simulation = run('builtin.diansai-sin-analyzer', [{}], 8000)
    expect(output(simulation, '输出 rms')).toBeCloseTo(Math.SQRT1_2, 2)
    expect(output(simulation, '输出 freq')).toBeCloseTo(50, 1)
    expect(output(simulation, '输出 amplitude')).toBeCloseTo(1, 2)
    expect(output(simulation, '输出 rms_total')).toBeCloseTo(Math.SQRT1_2, 3)
    expect(Math.abs(output(simulation, '输出 dc_offset'))).toBeLessThan(0.001)
    expect(output(simulation, '输出 locked')).toBe(1)
    const theta = output(simulation, '输出 theta')
    expect(theta).toBeGreaterThanOrEqual(0)
    expect(theta).toBeLessThan(Math.PI * 2)

    let pulses = 0
    let previousReady = 0
    for (let index = 0; index < 4000; index += 1) {
      simulation.advance(1)
      const ready = output(simulation, '输出 data_ready')
      if (ready >= 0.5) {
        expect(previousReady).toBe(0)
        pulses += 1
      }
      previousReady = ready
    }
    expect(pulses).toBeGreaterThanOrEqual(3)
  })

  it('单相功率计在同相时输出 P=0.5、Q=0、PF=1', () => {
    const simulation = run('builtin.diansai-power-meter', [{}, {}], 8000)
    expect(output(simulation, '输出 active_power')).toBeCloseTo(0.5, 2)
    expect(Math.abs(output(simulation, '输出 reactive_power'))).toBeLessThan(0.001)
    expect(output(simulation, '输出 apparent_power')).toBeCloseTo(0.5, 2)
    expect(output(simulation, '输出 power_factor')).toBeCloseTo(1, 2)
    expect(output(simulation, '输出 rms_voltage')).toBeCloseTo(Math.SQRT1_2, 2)
    expect(output(simulation, '输出 rms_current')).toBeCloseTo(Math.SQRT1_2, 2)
    expect(output(simulation, '输出 freq')).toBeCloseTo(50, 1)
    expect(output(simulation, '输出 locked')).toBe(1)

    let pulses = 0
    let previousReady = 0
    for (let index = 0; index < 4000; index += 1) {
      simulation.advance(1)
      const ready = output(simulation, '输出 data_ready')
      if (ready >= 0.5) {
        expect(previousReady).toBe(0)
        pulses += 1
      }
      previousReady = ready
    }
    expect(pulses).toBeGreaterThanOrEqual(3)
  })

  it('单相功率计在电流滞后 90° 时输出 Q=0.5（感性为正）', () => {
    const simulation = run('builtin.diansai-power-meter', [{}, { phase: -Math.PI / 2 }], 8000)
    expect(Math.abs(output(simulation, '输出 active_power'))).toBeLessThan(0.001)
    expect(output(simulation, '输出 reactive_power')).toBeCloseTo(0.5, 2)
    expect(output(simulation, '输出 apparent_power')).toBeCloseTo(0.5, 2)
    expect(Math.abs(output(simulation, '输出 power_factor'))).toBeLessThan(0.001)
  })
})
