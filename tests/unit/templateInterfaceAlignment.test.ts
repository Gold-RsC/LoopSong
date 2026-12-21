import { describe, expect, it } from 'vitest'
import { builtinComponents } from '../../src/components/presets'
import { collectComponentDependencies } from '../../src/components/definitions'
import { compileProject } from '../../src/engine/compile'
import { FunctionModuleHost } from '../../src/engine/functionRuntime'
import { findBuiltinFunctionModule } from '../../src/functions/builtinModules'
import type { Simulation } from '../../src/engine/simulation'
import type { BlockInstance, Connection, Project } from '../../src/schema/project'

const TICK_RATE = 20000
const TEMPLATE_PI = 3.1415926
const TEMPLATE_TWO_PI = TEMPLATE_PI * 2
const INV_SQRT2 = 0.70710678

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max)
}

/** 与 learning/template/dsp/atan2/atan2.c 的 Atan2_Fast 一致。 */
function fastAtan2(y: number, x: number): number {
  const ax = Math.abs(x)
  const ay = Math.abs(y)
  const den = ax > ay ? ax : ay
  if (den === 0) {
    return 0
  }
  const a = (ax < ay ? ax : ay) / den
  const s = a * a
  let r = a * (0.999866 + s * (-0.3302995 + s * (0.180141 + s * (-0.085133 + s * 0.0208351))))
  if (ay > ax) {
    r = 0.5 * TEMPLATE_PI - r
  }
  if (x < 0) {
    r = TEMPLATE_PI - r
  }
  if (y < 0) {
    r = -r
  }
  return r
}

/** 与 learning/template/measure/ac/sin_analyzer/sin_analyzer.c 逐行对应的参考实现。 */
class RefSinAnalyzer {
  private b0 = 0
  private a1 = 0
  private a2 = 0
  private qb0 = 0
  private qb1 = 0
  private u = [0, 0, 0]
  private osgU = [0, 0, 0]
  private osgQu = [0, 0, 0]
  private alphaPrev = 0
  private ampSqSum = 0
  private sqSum = 0
  private dcSum = 0
  private freqAvg: number
  private freqSum = 0
  private sampleCount = 0
  private freqCycles = 0
  private cycleCount = 0
  private freqValid = false
  private dataReadyFlag = false
  out = {
    rms: 0,
    freq: 0,
    amplitude: 0,
    theta: 0,
    rms_total: 0,
    dc_offset: 0,
    locked: 0,
  }

  constructor(
    private measureFreq: number,
    private minFreq: number,
    private maxFreq: number,
    private zcdThreshold: number,
  ) {
    const gridFreq = clamp(50, minFreq, maxFreq)
    this.freqAvg = gridFreq
    const x = (gridFreq * TEMPLATE_TWO_PI) / measureFreq
    const y = x * x
    const temp = 1 / (x + y + 4)
    this.b0 = x * temp
    this.a1 = 2 * (4 - y) * temp
    this.a2 = (x - y - 4) * temp
    this.qb0 = 0.5 * y * temp
    this.qb1 = this.qb0 * 2
  }

  update(sample: number): void {
    this.u[0] = sample
    this.osgU[0] =
      this.b0 * (this.u[0] - this.u[2]) + this.a1 * this.osgU[1] + this.a2 * this.osgU[2]
    this.osgQu[0] =
      this.qb0 * this.u[0] +
      this.qb1 * this.u[1] +
      this.qb0 * this.u[2] +
      this.a1 * this.osgQu[1] +
      this.a2 * this.osgQu[2]
    this.osgU[2] = this.osgU[1]
    this.osgU[1] = this.osgU[0]
    this.osgQu[2] = this.osgQu[1]
    this.osgQu[1] = this.osgQu[0]
    this.u[2] = this.u[1]
    this.u[1] = this.u[0]

    const alpha = this.osgU[0]
    const beta = this.osgQu[0]
    const magSq = alpha * alpha + beta * beta
    if (magSq > 1e-9) {
      let theta = fastAtan2(alpha, -beta)
      if (theta < 0) {
        theta += TEMPLATE_TWO_PI
      }
      this.out.theta = theta
    }

    const zc = this.alphaPrev < 0 && alpha > 0
    this.alphaPrev = alpha
    if (zc && this.sampleCount > 0) {
      const n = this.sampleCount
      const amp = Math.sqrt(this.ampSqSum / n)
      if (this.cycleCount < 2) {
        this.cycleCount += 1
      } else {
        this.freqSum += n
        this.freqCycles += 1
        if (this.freqCycles >= 4) {
          this.freqAvg = (this.measureFreq * this.freqCycles) / this.freqSum
          this.freqSum = 0
          this.freqCycles = 0
          this.freqValid = true
        }
        const valid =
          this.freqValid &&
          this.freqAvg >= this.minFreq &&
          this.freqAvg <= this.maxFreq &&
          amp * INV_SQRT2 >= this.zcdThreshold
        this.out.locked = valid ? 1 : 0
        if (valid) {
          this.out.rms = amp * INV_SQRT2
          this.out.amplitude = amp
          this.out.freq = this.freqAvg
          this.out.rms_total = Math.sqrt(this.sqSum / n)
          this.out.dc_offset = this.dcSum / n
          this.dataReadyFlag = true
        }
      }
      this.ampSqSum = 0
      this.sqSum = 0
      this.dcSum = 0
      this.sampleCount = 0
    }
    this.ampSqSum += magSq
    this.sqSum += sample * sample
    this.dcSum += sample
    this.sampleCount += 1
  }

  dataReady(): number {
    if (this.dataReadyFlag) {
      this.dataReadyFlag = false
      return 1
    }
    return 0
  }
}

interface ModuleRunner {
  call: (method: string, ...args: number[]) => unknown
}

function createModule(moduleId: string, initArgs: Record<string, unknown>): ModuleRunner {
  const host = new FunctionModuleHost(
    [],
    [{ id: 'default', moduleId, initArgs: structuredClone(initArgs) }],
    TICK_RATE,
  )
  host.ensureInstance('key', moduleId, 'default')
  return {
    call: (method, ...args) => host.callMethod('key', moduleId, 'default', method, args),
  }
}

function createComponentSimulation(
  componentId: string,
  sources: Array<Record<string, unknown>>,
  params: Record<string, unknown>,
): Simulation {
  const preset = builtinComponents.find((entry) => entry.id === componentId)
  if (!preset) {
    throw new Error(`缺少组件 ${componentId}`)
  }
  const blocks: BlockInstance[] = []
  const connections: Connection[] = []
  preset.inputs.forEach((input, index) => {
    blocks.push({
      id: `src${index}`,
      type: 'function',
      name: `src${index}`,
      position: { x: 0, y: index * 100 },
      params: {
        waveform: 'sine',
        amplitude: 1,
        frequency: 50,
        phase: 0,
        offset: 0,
        ...sources[index],
      },
    })
    connections.push({
      id: `c${index}`,
      from: { blockId: `src${index}`, port: 'y' },
      to: { blockId: 'inst', port: input.id },
    })
  })
  blocks.push({
    id: 'inst',
    type: 'component',
    name: 'inst',
    position: { x: 400, y: 0 },
    params: { componentId, ...params },
  })
  const project: Project = {
    version: 1,
    meta: { name: 'interface-alignment', createdAt: '', updatedAt: '' },
    global: { tickRate: TICK_RATE, mode: 'max' },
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

function sourceValue(simulation: Simulation, index: number): number {
  const block = simulation.blocks.find((entry) => entry.id === `src${index}`)
  if (!block) {
    throw new Error(`缺少输入块 src${index}`)
  }
  return block.outputValues[0]
}

function componentOutput(simulation: Simulation, portId: string): number {
  const block = simulation.blocks.find(
    (entry) => entry.type === 'componentOutput' && entry.params.portId === portId,
  )
  if (!block) {
    throw new Error(`缺少组件输出 ${portId}`)
  }
  return block.outputValues[0]
}

describe('内置库输出接口与 learning/template 字段对齐', () => {
  it('模板算法的函数对象输出、getter 字段与组件输出顺序对齐模板头文件', () => {
    const expectedModules: Record<
      string,
      { method: string; inputs: string[]; outputs: string[]; getter: string[] }
    > = {
      'builtin.module.sogi': {
        method: 'update',
        inputs: ['sample', 'grid_freq'],
        outputs: ['alpha', 'beta'],
        getter: ['alpha', 'beta'],
      },
      'builtin.module.soft-start': {
        method: 'update',
        inputs: ['target'],
        outputs: ['out'],
        getter: ['out'],
      },
      'builtin.module.lpf': {
        method: 'update',
        inputs: ['x'],
        outputs: ['out'],
        getter: ['out'],
      },
      'builtin.module.notch': {
        method: 'update',
        inputs: ['x'],
        outputs: ['out'],
        getter: ['out'],
      },
      'builtin.module.sliding': {
        method: 'update',
        inputs: ['x'],
        outputs: ['out'],
        getter: ['out'],
      },
      'builtin.module.kalman': {
        method: 'update',
        inputs: ['x'],
        outputs: ['out'],
        getter: ['out', 'p'],
      },
      'builtin.module.harmonic': {
        method: 'update',
        inputs: ['x'],
        outputs: ['out'],
        getter: ['out'],
      },
      'builtin.module.spll': {
        method: 'update',
        inputs: ['ac_voltage'],
        outputs: ['fo', 'theta', 'sine', 'cosine', 'u_Q', 'u_D'],
        getter: ['fo', 'theta', 'sine', 'cosine', 'u_Q', 'u_D'],
      },
      'builtin.module.sin-analyzer': {
        method: 'update',
        inputs: ['sample'],
        outputs: ['rms', 'freq', 'amplitude', 'theta', 'rms_total', 'dc_offset', 'locked'],
        getter: ['rms', 'freq', 'amplitude', 'theta', 'rms_total', 'dc_offset', 'locked'],
      },
      'builtin.module.power-meter': {
        method: 'update',
        inputs: ['voltage_sample', 'current_sample'],
        outputs: [
          'active_power',
          'reactive_power',
          'apparent_power',
          'power_factor',
          'rms_voltage',
          'rms_current',
          'freq',
          'locked',
        ],
        getter: [
          'active_power',
          'reactive_power',
          'apparent_power',
          'power_factor',
          'rms_voltage',
          'rms_current',
          'freq',
          'locked',
        ],
      },
      'builtin.module.goertzel': {
        method: 'update',
        inputs: ['sample'],
        outputs: ['magnitude', 'phase', 'ready'],
        getter: ['magnitude', 'phase', 'ready'],
      },
      'builtin.module.thd': {
        method: 'update',
        inputs: ['sample'],
        outputs: ['fundamental', 'thd'],
        getter: ['fundamental', 'thd'],
      },
      'builtin.module.dc-meter': {
        method: 'update',
        inputs: ['sample'],
        outputs: ['average', 'ripple', 'min_value', 'max_value'],
        getter: ['average', 'ripple', 'min_value', 'max_value'],
      },
      'builtin.module.mppt': {
        method: 'update',
        inputs: ['v_in', 'i_in'],
        outputs: ['out'],
        getter: ['out'],
      },
      'builtin.module.spwm': {
        method: 'update',
        inputs: ['amp', 'freq', 'phase'],
        outputs: ['duty', 'theta'],
        getter: ['duty', 'theta'],
      },
      'builtin.module.p': {
        method: 'update',
        inputs: ['now', 'target'],
        outputs: ['out'],
        getter: ['out'],
      },
      'builtin.module.pi': {
        method: 'update',
        inputs: ['now', 'target'],
        outputs: ['out'],
        getter: ['out', 'previousError'],
      },
      'builtin.module.pd': {
        method: 'update',
        inputs: ['now', 'target'],
        outputs: ['out'],
        getter: ['out', 'previousError'],
      },
      'builtin.module.pid': {
        method: 'update',
        inputs: ['now', 'target'],
        outputs: ['out'],
        getter: ['out', 'previousError'],
      },
      'builtin.module.pr': {
        method: 'update',
        inputs: ['now', 'target'],
        outputs: ['out'],
        getter: ['out'],
      },
      'builtin.module.qpr': {
        method: 'update',
        inputs: ['now', 'target'],
        outputs: ['out'],
        getter: ['out', 'error', 'resonance'],
      },
      'builtin.module.protect': {
        method: 'update',
        inputs: ['value'],
        outputs: ['over', 'under', 'tripped'],
        getter: ['over', 'under', 'tripped', 'over_count', 'under_count'],
      },
      'builtin.module.cv-cc': {
        method: 'update',
        inputs: ['v_out', 'i_out', 'v_target', 'i_target'],
        outputs: ['out'],
        getter: ['out', 'mode', 'voltage_output', 'current_output'],
      },
      'builtin.module.droop': {
        method: 'update',
        inputs: ['p', 'q'],
        outputs: ['freq', 'amplitude'],
        getter: ['freq', 'amplitude', 'p_filtered', 'q_filtered'],
      },
    }
    for (const [moduleId, expected] of Object.entries(expectedModules)) {
      const module = findBuiltinFunctionModule(moduleId)
      expect(module, moduleId).toBeDefined()
      const method = module?.methods.find((entry) => entry.name === expected.method)
      expect(method, `${moduleId}.${expected.method}`).toBeDefined()
      expect(method?.inputs.map((port) => port.id), `${moduleId} inputs`).toEqual(expected.inputs)
      expect(method?.outputs.map((port) => port.id), `${moduleId} outputs`).toEqual(
        expected.outputs,
      )
      expect(module?.getter?.fields.map((field) => field.id), `${moduleId} getter`).toEqual(
        expected.getter,
      )
    }

    const expectedComponents: Record<
      string,
      Array<{ id: string; label: string; kind: string }>
    > = {
      'builtin.diansai-sogi': [
        { id: 'alpha', label: 'alpha', kind: 'number' },
        { id: 'beta', label: 'beta', kind: 'number' },
      ],
      'builtin.diansai-soft-start': [{ id: 'out', label: 'out', kind: 'number' }],
      'builtin.diansai-lpf': [{ id: 'out', label: 'out', kind: 'number' }],
      'builtin.diansai-notch': [{ id: 'out', label: 'out', kind: 'number' }],
      'builtin.diansai-sliding': [{ id: 'out', label: 'out', kind: 'number' }],
      'builtin.diansai-kalman': [{ id: 'out', label: 'out', kind: 'number' }],
      'builtin.diansai-harmonic': [{ id: 'out', label: 'out', kind: 'number' }],
      'builtin.diansai-spll': [
        { id: 'out1', label: 'fo', kind: 'number' },
        { id: 'out2', label: 'theta', kind: 'number' },
        { id: 'out3', label: 'sine', kind: 'number' },
        { id: 'out4', label: 'cosine', kind: 'number' },
        { id: 'out5', label: 'u_Q', kind: 'number' },
        { id: 'out6', label: 'u_D', kind: 'number' },
      ],
      'builtin.diansai-sin-analyzer': [
        { id: 'out1', label: 'rms', kind: 'number' },
        { id: 'out2', label: 'freq', kind: 'number' },
        { id: 'out3', label: 'amplitude', kind: 'number' },
        { id: 'out4', label: 'theta', kind: 'number' },
        { id: 'out5', label: 'rms_total', kind: 'number' },
        { id: 'out6', label: 'dc_offset', kind: 'number' },
        { id: 'out7', label: 'locked', kind: 'bool' },
        { id: 'out8', label: 'data_ready', kind: 'trigger' },
      ],
      'builtin.diansai-power-meter': [
        { id: 'out1', label: 'active_power', kind: 'number' },
        { id: 'out2', label: 'reactive_power', kind: 'number' },
        { id: 'out3', label: 'apparent_power', kind: 'number' },
        { id: 'out4', label: 'power_factor', kind: 'number' },
        { id: 'out5', label: 'rms_voltage', kind: 'number' },
        { id: 'out6', label: 'rms_current', kind: 'number' },
        { id: 'out7', label: 'freq', kind: 'number' },
        { id: 'out8', label: 'locked', kind: 'bool' },
        { id: 'out9', label: 'data_ready', kind: 'trigger' },
      ],
      'builtin.diansai-dc-meter': [
        { id: 'out1', label: 'average', kind: 'number' },
        { id: 'out2', label: 'ripple', kind: 'number' },
        { id: 'out3', label: 'min_value', kind: 'number' },
        { id: 'out4', label: 'max_value', kind: 'number' },
        { id: 'out5', label: 'data_ready', kind: 'trigger' },
      ],
      'builtin.diansai-goertzel': [
        { id: 'magnitude', label: 'magnitude', kind: 'number' },
        { id: 'phase', label: 'phase', kind: 'number' },
        { id: 'ready', label: 'ready', kind: 'bool' },
      ],
      'builtin.diansai-thd': [
        { id: 'fundamental', label: 'fundamental', kind: 'number' },
        { id: 'thd', label: 'thd', kind: 'number' },
        { id: 'data_ready', label: 'data_ready', kind: 'trigger' },
      ],
      'builtin.diansai-mppt': [{ id: 'out', label: 'out', kind: 'number' }],
      'builtin.diansai-spwm': [
        { id: 'duty', label: 'duty', kind: 'number' },
        { id: 'theta', label: 'theta', kind: 'number' },
      ],
      'builtin.diansai-p': [{ id: 'out', label: 'out', kind: 'number' }],
      'builtin.diansai-pi': [{ id: 'out', label: 'out', kind: 'number' }],
      'builtin.diansai-pd': [{ id: 'out', label: 'out', kind: 'number' }],
      'builtin.diansai-pid': [{ id: 'out', label: 'out', kind: 'number' }],
      'builtin.diansai-pr': [{ id: 'out', label: 'out', kind: 'number' }],
      'builtin.diansai-qpr': [{ id: 'out', label: 'out', kind: 'number' }],
      'builtin.diansai-protect': [
        { id: 'over', label: 'over', kind: 'bool' },
        { id: 'under', label: 'under', kind: 'bool' },
        { id: 'tripped', label: 'tripped', kind: 'bool' },
      ],
      'builtin.diansai-cv-cc': [{ id: 'out', label: 'out', kind: 'number' }],
      'builtin.diansai-droop': [
        { id: 'freq', label: 'freq', kind: 'number' },
        { id: 'amplitude', label: 'amplitude', kind: 'number' },
      ],
    }
    for (const [componentId, expected] of Object.entries(expectedComponents)) {
      const component = builtinComponents.find((entry) => entry.id === componentId)
      expect(component, componentId).toBeDefined()
      expect(
        component?.outputs.map((port) => ({
          id: port.id,
          label: port.label,
          kind: port.kind ?? 'number',
        })),
        componentId,
      ).toEqual(expected)
    }
    for (const [componentId, portIds] of Object.entries({
      'builtin.diansai-sogi': ['sample', 'grid_freq'],
      'builtin.diansai-spll': ['in1'],
      'builtin.diansai-sin-analyzer': ['in1'],
      'builtin.diansai-power-meter': ['in1', 'in2'],
      'builtin.diansai-mppt': ['v_in', 'i_in'],
    })) {
      const component = builtinComponents.find((entry) => entry.id === componentId)
      expect(component?.inputs.map((port) => port.id), componentId).toEqual(portIds)
    }
  })

  it('正弦分析器函数对象与 sin_analyzer.c 逐 tick 一致（含 Atan2_Fast 相位与 dataReady）', () => {
    const runner = createModule('builtin.module.sin-analyzer', {
      grid_freq: 50,
      min_freq: 45,
      max_freq: 55,
      zcd_threshold: 0.01,
    })
    const reference = new RefSinAnalyzer(TICK_RATE, 45, 55, 0.01)
    for (let tick = 0; tick < 8000; tick += 1) {
      const time = tick / TICK_RATE
      const sample =
        10 * Math.sin(TEMPLATE_TWO_PI * 50 * time) +
        0.5 * Math.sin(TEMPLATE_TWO_PI * 150 * time) +
        1.5
      const actual = runner.call('update', sample) as Record<string, number>
      reference.update(sample)
      expect(actual.rms, `tick ${tick} rms`).toBeCloseTo(reference.out.rms, 12)
      expect(actual.freq, `tick ${tick} freq`).toBeCloseTo(reference.out.freq, 12)
      expect(actual.amplitude, `tick ${tick} amplitude`).toBeCloseTo(reference.out.amplitude, 12)
      expect(actual.theta, `tick ${tick} theta`).toBeCloseTo(reference.out.theta, 12)
      expect(actual.rms_total, `tick ${tick} rms_total`).toBeCloseTo(reference.out.rms_total, 12)
      expect(actual.dc_offset, `tick ${tick} dc_offset`).toBeCloseTo(reference.out.dc_offset, 12)
      expect(actual.locked, `tick ${tick} locked`).toBe(reference.out.locked)
      expect(runner.call('dataReady'), `tick ${tick} dataReady`).toBe(reference.dataReady())
    }
  })

  it('单相功率计函数对象与组件输出逐 tick 一致（字段名与顺序对齐 power_meter.h）', () => {
    const simulation = createComponentSimulation(
      'builtin.diansai-power-meter',
      [{}, { phase: -Math.PI / 2 }],
      { grid_freq: 50, min_freq: 45, max_freq: 55 },
    )
    const runner = createModule('builtin.module.power-meter', {
      grid_freq: 50,
      min_freq: 45,
      max_freq: 55,
    })
    const keys = [
      'active_power',
      'reactive_power',
      'apparent_power',
      'power_factor',
      'rms_voltage',
      'rms_current',
      'freq',
      'locked',
    ] as const
    for (let tick = 0; tick < 12000; tick += 1) {
      simulation.advance(1)
      const actual = runner.call(
        'update',
        sourceValue(simulation, 0),
        sourceValue(simulation, 1),
      ) as Record<string, number>
      keys.forEach((key, index) => {
        expect(actual[key], `tick ${tick} ${key}`).toBeCloseTo(
          componentOutput(simulation, `out${index + 1}`),
          9,
        )
      })
      expect(runner.call('dataReady'), `tick ${tick} dataReady`).toBe(
        componentOutput(simulation, 'out9') >= 0.5 ? 1 : 0,
      )
    }
  })

  it('SPLL 函数对象与组件输出逐 tick 一致（输出对齐 spll_1ph_sogi.h）', () => {
    const simulation = createComponentSimulation('builtin.diansai-spll', [{}], {})
    const runner = createModule('builtin.module.spll', {
      grid_freq: 50,
      omega_n: TEMPLATE_TWO_PI * 20,
      zeta: 0.707,
    })
    const keys = ['fo', 'theta', 'sine', 'cosine', 'u_Q', 'u_D'] as const
    for (let tick = 0; tick < 8000; tick += 1) {
      simulation.advance(1)
      const actual = runner.call('update', sourceValue(simulation, 0)) as Record<string, number>
      keys.forEach((key, index) => {
        expect(actual[key], `tick ${tick} ${key}`).toBeCloseTo(
          componentOutput(simulation, `out${index + 1}`),
          9,
        )
      })
    }
    runner.call('reset')
    const resetState = runner.call('get') as Record<string, number>
    expect(resetState.fo).toBe(0)
    expect(resetState.theta).toBe(0)
    expect(resetState.sine).toBe(0)
    expect(resetState.cosine).toBe(0)
    expect(resetState.u_Q).toBe(0)
    expect(resetState.u_D).toBe(0)
  })
})
