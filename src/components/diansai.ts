import { migrateLegacyInputParams } from '../blocks/catalog'
import { normalizeInterfacePositions } from '../layout/positions'
import type {
  BlockInstance,
  ComponentDefinition,
  ComponentParam,
  Connection,
} from '../schema/project'

/**
 * 内置算法组件库：把 STM32 模板中的 filter / sin_analyzer / spll / power_meter
 * 用元件库里的基础块重新搭建。复杂 DSP 算法只使用最小块 + 通用数学块，
 * 不引入 LC、状态空间、电机等“成品”对象。
 *
 * 与模板的对应关系：
 * - 采样频率直接取当前工程 tickRate（clock.dt），对应 C 的 measure_freq /
 *   sample_freq / isr_freq；这些值在嵌入式工程中必须与实际调用频率一致。
 * - 系数、状态更新顺序和差分方程逐项对齐模板；仿真使用 double，C 模板使用
 *   float32，因此极小量级上会有浮点精度差异。
 * - bool 组合统一使用逻辑与 / 或 / 非元件，不用乘法或加法替代。
 * - sin_analyzer / power_meter 只使用 SOGI 的 α/β 分量；模板里同步更新但不参与
 *   输出的 PLL 环路不重复搭建，α/β 不受该环路影响。
 * - 模板已把 data_ready 移入 trigger 结构，通过 Sin_Analyzer_Data_Ready() /
 *   Power_Meter_Data_Ready() 检查并清除。仿真组件没有消费者清零接口，因此
 *   内部经过脉冲器整理为 1 tick 脉冲；等价于每个 tick 调用一次 Data_Ready()
 *   并消费一次结果。结构上直接是 trigger 信号，可接到组件触发端口。
 */

/** 模板 mbase.h 使用 MATH_PI 3.1415926f，这里保持同一常数。 */
const MATH_PI = 3.1415926
const TWO_PI = MATH_PI * 2
const INV_SQRT2 = 0.70710678

type NumberBinding = number | { $param: string }
type Params = Record<string, unknown>

interface Sig {
  id: string
  port: string
}

class Graph {
  readonly blocks: BlockInstance[] = []
  readonly connections: Connection[] = []
  private nextBlock = 0
  private nextConnection = 0

  constructor(private readonly prefix: string) {}

  add(type: string, name: string, params: Params = {}): string {
    const id = `${this.prefix}b${++this.nextBlock}`
    const index = this.blocks.length
    this.blocks.push({
      id,
      type,
      name,
      position: {
        x: 80 + (index % 10) * 220,
        y: 80 + Math.floor(index / 10) * 150,
      },
      params,
    })
    return id
  }

  link(from: Sig, toBlock: string, toPort: string): void {
    this.connections.push({
      id: `${this.prefix}c${++this.nextConnection}`,
      from: { blockId: from.id, port: from.port },
      to: { blockId: toBlock, port: toPort },
    })
  }

  input(portId: string, label: string): Sig {
    const id = this.add('componentInput', `输入 ${label}`, { portId })
    return { id, port: 'y' }
  }

  output(portId: string, label: string): Sig {
    const id = this.add('componentOutput', `输出 ${label}`, { portId })
    return { id, port: 'y' }
  }

  param(paramId: string, label: string): Sig {
    const id = this.add('componentParam', `参数 ${label}`, { paramId })
    return { id, port: 'v' }
  }

  constant(value: number, label: string): Sig {
    const id = this.add('constant', label, { value })
    return { id, port: 'v' }
  }

  clock(): { t: Sig; dt: Sig } {
    const id = this.add('clock', '仿真时钟')
    return { t: { id, port: 't' }, dt: { id, port: 'dt' } }
  }
}

function gain(g: Graph, u: Sig, k: NumberBinding, name: string): Sig {
  const id = g.add('gain', name, { k })
  g.link(u, id, 'u')
  return { id, port: 'y' }
}

function mul(g: Graph, a: Sig, b: Sig, name: string): Sig {
  const id = g.add('multiply', name)
  g.link(a, id, 'a')
  g.link(b, id, 'b')
  return { id, port: 'y' }
}

function div(g: Graph, a: Sig, b: Sig, name: string): Sig {
  const id = g.add('divide', name)
  g.link(a, id, 'a')
  g.link(b, id, 'b')
  return { id, port: 'y' }
}

/** 四输入求和；超过四个输入时自动串联。 */
function sum(g: Graph, terms: Array<[Sig, number?]>, name: string): Sig {
  const pending = terms.map(([sig, sign]) => ({ sig, sign: sign ?? 1 }))
  let acc: Sig | null = null
  let segment = 0
  const ports = ['a', 'b', 'c', 'd'] as const

  while (pending.length > 0) {
    const slots: Array<{ sig: Sig; sign: number } | null> = [null, null, null, null]
    let slot = 0
    if (acc) {
      slots[0] = { sig: acc, sign: 1 }
      slot = 1
    }
    const capacity = acc ? 3 : 4
    for (let index = 0; index < capacity && pending.length > 0; index += 1) {
      slots[slot] = pending.shift() ?? null
      slot += 1
    }
    const signs = slots.map((entry) => (entry ? entry.sign : 0))
    const id = g.add('sum', segment === 0 ? name : `${name}·${segment + 1}`, { signs })
    slots.forEach((entry, index) => {
      if (entry) {
        g.link(entry.sig, id, ports[index])
      }
    })
    acc = { id, port: 'y' }
    segment += 1
  }

  if (!acc) {
    throw new Error('求和至少需要一个输入')
  }
  return acc
}

function delayOut(g: Graph, initial: NumberBinding, name: string): Sig {
  const id = g.add('unitDelay', name, { initial })
  return { id, port: 'y' }
}

function delay(g: Graph, u: Sig, initial: NumberBinding, name: string): Sig {
  const output = delayOut(g, initial, name)
  g.link(u, output.id, 'u')
  return output
}

function compare(g: Graph, a: Sig, b: Sig, mode: string, name: string): Sig {
  const id = g.add('compare', name, { mode })
  g.link(a, id, 'a')
  g.link(b, id, 'b')
  return { id, port: 'y' }
}

function and(g: Graph, a: Sig, b: Sig, name: string): Sig {
  const id = g.add('and', name)
  g.link(a, id, 'a')
  g.link(b, id, 'b')
  return { id, port: 'y' }
}

function select(g: Graph, cond: Sig, a: Sig, b: Sig, name: string): Sig {
  const id = g.add('select', name)
  g.link(cond, id, 'cond')
  g.link(a, id, 'a')
  g.link(b, id, 'b')
  return { id, port: 'y' }
}

function minOf(g: Graph, a: Sig, b: Sig, name: string): Sig {
  const id = g.add('min', name)
  g.link(a, id, 'a')
  g.link(b, id, 'b')
  return { id, port: 'y' }
}

function orLogic(g: Graph, a: Sig, b: Sig, name: string): Sig {
  const id = g.add('or', name)
  g.link(a, id, 'a')
  g.link(b, id, 'b')
  return { id, port: 'y' }
}

function accumulator(
  g: Graph,
  x: Sig,
  reset: Sig | null,
  initial: NumberBinding,
  name: string,
): { y: Sig; prev: Sig } {
  const id = g.add('accumulator', name, { initial })
  g.link(x, id, 'x')
  if (reset) {
    g.link(reset, id, 'reset')
  }
  return { y: { id, port: 'y' }, prev: { id, port: 'prev' } }
}

function sampleHold(g: Graph, u: Sig, enable: Sig, initial: NumberBinding, name: string): Sig {
  const id = g.add('sampleHold', name, { initial })
  g.link(u, id, 'u')
  g.link(enable, id, 'enable')
  return { id, port: 'y' }
}

/** 脉冲器：把布尔事件整理成单 tick 触发脉冲。 */
function pulse(g: Graph, u: Sig, mode: string, name: string): Sig {
  const id = g.add('triggerOut', name, { mode })
  g.link(u, id, 'u')
  return { id, port: 'trig' }
}

function sinCos(
  g: Graph,
  angle: Sig,
  name: string,
  params: Params = {},
): { sin: Sig; cos: Sig; angle: Sig } {
  const id = g.add('sinCos', name, params)
  g.link(angle, id, 'theta')
  return {
    sin: { id, port: 'sin' },
    cos: { id, port: 'cos' },
    angle: { id, port: 'angle' },
  }
}

function sqrt(g: Graph, u: Sig, name: string): Sig {
  const id = g.add('sqrt', name)
  g.link(u, id, 'u')
  return { id, port: 'y' }
}

function atan2(g: Graph, y: Sig, x: Sig, name: string): Sig {
  const id = g.add('atan2', name)
  g.link(y, id, 'y')
  g.link(x, id, 'x')
  return { id, port: 'theta' }
}

/** 与模板 clamp(x, min, max) 一致：上下限由动态输入给定。 */
function clampSignal(g: Graph, value: Sig, min: Sig, max: Sig, name: string): Sig {
  const id = g.add('saturation', name)
  g.link(value, id, 'u')
  g.link(min, id, 'min')
  g.link(max, id, 'max')
  return { id, port: 'y' }
}

function saturation(
  g: Graph,
  value: Sig,
  min: NumberBinding,
  max: NumberBinding,
  name: string,
): Sig {
  const id = g.add('saturation', name, { min, max })
  g.link(value, id, 'u')
  return { id, port: 'y' }
}

function numberParam(
  id: string,
  label: string,
  defaultValue: number,
  unit?: string,
  step = 0.01,
  min?: number,
  max?: number,
): ComponentParam {
  return { id, label, kind: 'number', defaultValue, unit, step, min, max }
}

interface ComponentLibraryMeta {
  id: string
  name: string
}

const FILTER_LIBRARY: ComponentLibraryMeta = {
  id: 'diansai-filter',
  name: '滤波',
}
const MEASURE_LIBRARY: ComponentLibraryMeta = {
  id: 'diansai-measure',
  name: '测量',
}
const CONTROL_LIBRARY: ComponentLibraryMeta = {
  id: 'diansai-control',
  name: '控制器',
}
const BASE_LIBRARY: ComponentLibraryMeta = {
  id: 'diansai-base',
  name: '基础',
}
const POWER_LIBRARY: ComponentLibraryMeta = {
  id: 'diansai-power',
  name: '功率级',
}

function component(
  id: string,
  name: string,
  description: string,
  params: ComponentParam[],
  inputs: ComponentDefinition['inputs'],
  outputs: ComponentDefinition['outputs'],
  build: (g: Graph) => void,
  library: ComponentLibraryMeta,
): ComponentDefinition {
  const slug = id.replace(/[^a-zA-Z0-9]/g, '')
  const g = new Graph(`${slug}_`)
  build(g)
  return {
    id,
    name,
    description,
    libraryId: library.id,
    libraryName: library.name,
    params,
    inputs,
    outputs,
    blocks: g.blocks,
    connections: g.connections,
  }
}

/**
 * SOGI 正交信号发生器：与模板 spll_1ph_sogi.c 的系数和差分方程一致。
 * 输入 u、电网频率 gridFreq、仿真步长 dt，输出 α（同相）与 β（正交）。
 */
function addSogi(
  g: Graph,
  u: Sig,
  gridFreq: Sig,
  dt: Sig,
  label: string,
): { alpha: Sig; beta: Sig } {
  const w = gain(g, gridFreq, TWO_PI, `${label} ω`)
  const x = mul(g, w, dt, `${label} x=ω·dt`)
  const y = mul(g, x, x, `${label} y=x²`)
  const four = g.constant(4, `${label} 常数 4`)
  const one = g.constant(1, `${label} 常数 1`)
  const two = g.constant(2, `${label} 常数 2`)
  const half = g.constant(0.5, `${label} 常数 0.5`)

  const sumXY4 = sum(g, [[x], [y], [four]], `${label} x+y+4`)
  const temp = div(g, one, sumXY4, `${label} temp`)
  const b0 = mul(g, x, temp, `${label} b0`)

  const fourMinusY = sum(g, [[four], [y, -1]], `${label} 4−y`)
  const a1 = mul(g, mul(g, fourMinusY, two, `${label} 2(4−y)`), temp, `${label} a1`)
  const xMinusYMinus4 = sum(g, [[x], [y, -1], [four, -1]], `${label} x−y−4`)
  const a2 = mul(g, xMinusYMinus4, temp, `${label} a2`)
  const qb0 = mul(g, mul(g, y, half, `${label} 0.5y`), temp, `${label} qb0`)
  const qb1 = mul(g, qb0, two, `${label} qb1`)

  const u1 = delay(g, u, 0, `${label} u[n−1]`)
  const u2 = delay(g, u1, 0, `${label} u[n−2]`)

  const alphaId = g.add('sum', `${label} α`, { signs: [1, 1, 1, 0] })
  const alpha: Sig = { id: alphaId, port: 'y' }
  const alpha1 = delay(g, alpha, 0, `${label} α[n−1]`)
  const alpha2 = delay(g, alpha1, 0, `${label} α[n−2]`)

  const deltaU = sum(g, [[u], [u2, -1]], `${label} u−u[n−2]`)
  const direct = mul(g, deltaU, b0, `${label} 直接通路`)
  const alphaTerm1 = mul(g, alpha1, a1, `${label} a1·α[n−1]`)
  const alphaTerm2 = mul(g, alpha2, a2, `${label} a2·α[n−2]`)
  g.link(direct, alphaId, 'a')
  g.link(alphaTerm1, alphaId, 'b')
  g.link(alphaTerm2, alphaId, 'c')

  const betaId = g.add('sum', `${label} β`, { signs: [1, 1, 0, 0] })
  const beta: Sig = { id: betaId, port: 'y' }
  const beta1 = delay(g, beta, 0, `${label} β[n−1]`)
  const beta2 = delay(g, beta1, 0, `${label} β[n−2]`)

  const q0 = mul(g, u, qb0, `${label} qb0·u`)
  const q1 = mul(g, u1, qb1, `${label} qb1·u[n−1]`)
  const q2 = mul(g, u2, qb0, `${label} qb2·u[n−2]`)
  const q3 = mul(g, beta1, a1, `${label} a1·β[n−1]`)
  const q4 = mul(g, beta2, a2, `${label} a2·β[n−2]`)
  const quadrature = sum(g, [[q0], [q1], [q2], [q3]], `${label} 正交通路`)
  g.link(quadrature, betaId, 'a')
  g.link(q4, betaId, 'b')

  return { alpha, beta }
}

/** 软启动 / 斜率限制器：每次调用最多向目标移动 step，与模板 soft_start 一致。 */
function softStartComponent(): ComponentDefinition {
  return component(
    'builtin.diansai-soft-start',
    '软启动',
    '与模板 control/common/soft_start 一致：输出每次最多向目标移动 step；进入 step 范围后直接等于目标；上电从 start 开始。',
    [
      numberParam('step', '步长 step', 0.01, undefined, 0.001, 0),
      numberParam('start', '起始值', 0, undefined, 0.001),
    ],
    [{ id: 'in1', label: '目标值' }],
    [{ id: 'out', label: 'out' }],
    (g) => {
      const target = g.input('in1', '目标值')
      const step = g.param('step', '步长')
      const value = delayOut(g, { $param: 'start' }, '当前值')
      const upper = sum(g, [[value], [step]], '上限')
      const lower = sum(g, [[value], [step, -1]], '下限')
      const next = clampSignal(g, target, lower, upper, '软启动限幅')
      g.link(next, value.id, 'u')
      const out = g.output('out', 'out')
      g.link(next, out.id, 'u')
    },
    BASE_LIBRARY,
  )
}

/** 可复用的 SOGI 正交信号发生器组件；频率作为输入信号，便于上层限幅/调参。 */
function sogiComponent(): ComponentDefinition {
  return component(
    'builtin.diansai-sogi',
    'SOGI 正交信号发生器',
    '与模板 dsp/sogi 一致：输入采样值 sample 与电网频率 grid_freq（对应 SOGI_Init / SOGI_Set_Grid_Frequency 的 grid_freq，运行时可变），输出同相分量 alpha 与正交分量 beta；采样频率取工程 tickRate。',
    [],
    [
      { id: 'sample', label: 'sample（采样值）' },
      { id: 'grid_freq', label: 'grid_freq（电网频率）', unit: 'Hz' },
    ],
    [
      { id: 'alpha', label: 'alpha' },
      { id: 'beta', label: 'beta' },
    ],
    (g) => {
      const sample = g.input('sample', '采样值')
      const gridFreq = g.input('grid_freq', '电网频率')
      const dt = g.clock().dt
      const { alpha, beta } = addSogi(g, sample, gridFreq, dt, 'SOGI')
      const outAlpha = g.output('alpha', 'alpha')
      const outBeta = g.output('beta', 'beta')
      g.link(alpha, outAlpha.id, 'u')
      g.link(beta, outBeta.id, 'u')
    },
    BASE_LIBRARY,
  )
}

/** 在组件内部直接嵌套 SOGI 组件，不展开其内部实现。 */
function nestSogi(g: Graph, u: Sig, freq: Sig, name: string): { alpha: Sig; beta: Sig } {
  const id = g.add('component', name, { componentId: 'builtin.diansai-sogi' })
  g.link(u, id, 'sample')
  g.link(freq, id, 'grid_freq')
  return {
    alpha: { id, port: 'alpha' },
    beta: { id, port: 'beta' },
  }
}

function slidingAverage(): ComponentDefinition {
  return component(
    'builtin.diansai-sliding',
    '滑动平均滤波（5点）',
    '与模板 filter/sliding 一致：窗口 5 点，sum += x[n]−x[n−5]，y = clamp(sum/5, out_min, out_max)；累加和保持未截断，输出限幅不会卡死累加器。',
    [
      numberParam('out_min', '输出下限', -1e6, undefined, 1),
      numberParam('out_max', '输出上限', 1e6, undefined, 1),
      numberParam('initial_value', '初始值', 0, undefined, 0.1),
    ],
    [{ id: 'in1', label: 'x' }],
    [{ id: 'out', label: 'out' }],
    (g) => {
      const x = g.input('in1', 'x')
      const five = g.constant(5, '窗口 5')
      const d1 = delay(g, x, { $param: 'initial_value' }, 'x[n−1]')
      const d2 = delay(g, d1, { $param: 'initial_value' }, 'x[n−2]')
      const d3 = delay(g, d2, { $param: 'initial_value' }, 'x[n−3]')
      const d4 = delay(g, d3, { $param: 'initial_value' }, 'x[n−4]')
      const d5 = delay(g, d4, { $param: 'initial_value' }, 'x[n−5]')

      // 累加和独立于输出限幅：模板修复后 sum 保持未截断，避免限幅时累加器卡死。
      const deltaPrev = delayOut(g, 0, '增量累加[n−1]')
      const deltaNext = sum(g, [[deltaPrev], [x], [d5, -1]], 'sum += x−x[n−5]')
      g.link(deltaNext, deltaPrev.id, 'u')
      const initialSum = mul(g, g.param('initial_value', '初始值'), five, '5·initial')
      const windowSum = sum(g, [[deltaNext], [initialSum]], '窗口和')
      const average = div(g, windowSum, five, '÷5')

      const outputLimit = saturation(
        g,
        average,
        { $param: 'out_min' },
        { $param: 'out_max' },
        '输出限幅',
      )
      const output = g.output('out', 'out')
      g.link(outputLimit, output.id, 'u')
    },
    FILTER_LIBRARY,
  )
}

function kalmanFilter(): ComponentDefinition {
  return component(
    'builtin.diansai-kalman',
    'Kalman 滤波',
    '与模板 filter/kalman 一致的一维 Kalman：P←P+Q，K=P/(P+R)，x←x+K·(测量−x)。',
    [
      numberParam('Q', '系统噪声 Q', 1e-4, undefined, 1e-5, 0),
      numberParam('R', '测量噪声 R', 1e-2, undefined, 1e-4, 0),
      numberParam('out_min', '输出下限', -1e6, undefined, 1),
      numberParam('out_max', '输出上限', 1e6, undefined, 1),
      numberParam('initial_value', '初始值', 0, undefined, 0.1),
    ],
    [{ id: 'in1', label: '测量值' }],
    [{ id: 'out', label: 'out' }],
    (g) => {
      const measurement = g.input('in1', '测量值')
      const one = g.constant(1, '常数 1')
      const q = g.param('Q', 'Q')
      const r = g.param('R', 'R')

      const pPrev = delayOut(g, 1, 'P[n−1]')
      const pPlusQ = sum(g, [[pPrev], [q]], 'P+Q')
      const k = div(g, pPlusQ, sum(g, [[pPlusQ], [r]], 'P+R'), 'K')
      const pNext = mul(g, sum(g, [[one], [k, -1]], '1−K'), pPlusQ, 'P[n]')
      g.link(pNext, pPrev.id, 'u')

      const xPrev = delayOut(g, { $param: 'initial_value' }, 'x[n−1]')
      const error = sum(g, [[measurement], [xPrev, -1]], '测量−估计')
      const correction = mul(g, k, error, 'K·误差')
      const satId = g.add('saturation', '输出限幅', {
        min: { $param: 'out_min' },
        max: { $param: 'out_max' },
      })
      const estimate: Sig = { id: satId, port: 'y' }
      g.link(sum(g, [[xPrev], [correction]], 'x[n]'), satId, 'u')
      g.link(estimate, xPrev.id, 'u')

      const output = g.output('out', 'out')
      g.link(estimate, output.id, 'u')
    },
    FILTER_LIBRARY,
  )
}

/**
 * 二阶 IIR 陷波器；harmonic 为谐波次数，中心频率 = harmonic × gridFreq。
 * 系数与模板 dsp/notch 一致，内部用单位延迟、乘法、求和搭建差分方程。
 */
function addNotch(
  g: Graph,
  input: Sig,
  harmonic: number,
  gridFreq: Sig,
  q: Sig,
  twoPiDt: Sig,
  one: Sig,
  label: string,
): Sig {
  const center = gain(g, gridFreq, harmonic, `${label} ${harmonic} 次频率`)
  const w0 = mul(g, center, twoPiDt, `${label} ω0`)
  const trig = sinCos(g, w0, `${label} sin/cos`)
  const twoQ = gain(g, q, 2, `${label} 2Q`)
  const alpha = div(g, trig.sin, twoQ, `${label} α`)
  const invA0 = div(g, one, sum(g, [[one], [alpha]], `${label} 1+α`), `${label} 1/a0`)
  const b1 = mul(g, gain(g, trig.cos, -2, `${label} −2cos`), invA0, `${label} b1`)
  const a2 = mul(g, sum(g, [[one], [alpha, -1]], `${label} 1−α`), invA0, `${label} a2`)

  const x1 = delay(g, input, { $param: 'initial_value' }, `${label} x[n−1]`)
  const x2 = delay(g, x1, { $param: 'initial_value' }, `${label} x[n−2]`)
  const y1 = delayOut(g, { $param: 'initial_value' }, `${label} y[n−1]`)
  const y2 = delay(g, y1, { $param: 'initial_value' }, `${label} y[n−2]`)

  const t0 = mul(g, invA0, input, `${label} b0·x`)
  const t1 = mul(g, b1, x1, `${label} b1·x[n−1]`)
  const t2 = mul(g, invA0, x2, `${label} b2·x[n−2]`)
  const t3 = mul(g, b1, y1, `${label} a1·y[n−1]`)
  const t4 = mul(g, a2, y2, `${label} a2·y[n−2]`)
  const pre = sum(g, [[t0], [t1], [t2], [t3, -1]], `${label} 差分前三项`)
  const y = sum(g, [[pre], [t4, -1]], `${label} y[n]`)
  g.link(y, y1.id, 'u')
  return y
}

function harmonicFilter(): ComponentDefinition {
  return component(
    'builtin.diansai-harmonic',
    '谐波抑制滤波（2/3/5次）',
    '与模板 filter/harmonic 一致：三个二阶陷波器级联，Q 固定为 30，按 gain_2 / gain_3 / gain_5 抑制 2、3、5 次谐波。',
    [
      numberParam('gain_2', '2 次抑制', 1, undefined, 0.01, 0, 1),
      numberParam('gain_3', '3 次抑制', 1, undefined, 0.01, 0, 1),
      numberParam('gain_5', '5 次抑制', 1, undefined, 0.01, 0, 1),
      numberParam('grid_freq', '基波频率', 50, 'Hz', 1, 0.1),
      numberParam('out_min', '输出下限', -1e6, undefined, 1),
      numberParam('out_max', '输出上限', 1e6, undefined, 1),
      numberParam('initial_value', '初始值', 0, undefined, 0.1),
    ],
    [{ id: 'in1', label: 'x' }],
    [{ id: 'out', label: 'out' }],
    (g) => {
      const input = g.input('in1', 'x')
      const gridFreq = g.param('grid_freq', '基波频率')
      const q = g.constant(30, '陷波 Q=30')
      const gain2 = g.param('gain_2', '2 次抑制')
      const gain3 = g.param('gain_3', '3 次抑制')
      const gain5 = g.param('gain_5', '5 次抑制')
      const one = g.constant(1, '常数 1')
      const dt = g.clock().dt
      const twoPiDt = mul(g, g.constant(TWO_PI, '常数 2π'), dt, '2π·dt')

      const n2 = addNotch(g, input, 2, gridFreq, q, twoPiDt, one, '2 次陷波')
      const stage1 = sum(
        g,
        [[input], [mul(g, gain2, sum(g, [[input], [n2, -1]], 'x−notch2'), 'g2·差'), -1]],
        '级联 1',
      )

      const n3 = addNotch(g, stage1, 3, gridFreq, q, twoPiDt, one, '3 次陷波')
      const stage2 = sum(
        g,
        [[stage1], [mul(g, gain3, sum(g, [[stage1], [n3, -1]], 'x−notch3'), 'g3·差'), -1]],
        '级联 2',
      )

      const n5 = addNotch(g, stage2, 5, gridFreq, q, twoPiDt, one, '5 次陷波')
      const stage3 = sum(
        g,
        [[stage2], [mul(g, gain5, sum(g, [[stage2], [n5, -1]], 'x−notch5'), 'g5·差'), -1]],
        '级联 3',
      )

      const satId = g.add('saturation', '输出限幅', {
        min: { $param: 'out_min' },
        max: { $param: 'out_max' },
      })
      g.link(stage3, satId, 'u')
      const output = g.output('out', 'out')
      g.link({ id: satId, port: 'y' }, output.id, 'u')
    },
    FILTER_LIBRARY,
  )
}

function spll(): ComponentDefinition {
  return component(
    'builtin.diansai-spll',
    'SOGI 单相锁相环',
    '与模板 measure/ac/spll 一致：SOGI 正交分解 + Park + 幅值归一化环路 + VCO，输出频率、相位与正余弦。',
    [
      numberParam('grid_freq', '额定频率', 50, 'Hz', 1, 0.1),
      numberParam('omega_n', '环路自然频率 ωn', TWO_PI * 20, 'rad/s', 1, 0.1),
      numberParam('zeta', '阻尼比 ζ', 0.707, undefined, 0.01, 0.01),
    ],
    [{ id: 'in1', label: 'ac_voltage（电压采样）' }],
    [
      { id: 'out1', label: 'fo', unit: 'Hz' },
      { id: 'out2', label: 'theta', unit: 'rad' },
      { id: 'out3', label: 'sine' },
      { id: 'out4', label: 'cosine' },
      { id: 'out5', label: 'u_Q', unit: 'V' },
      { id: 'out6', label: 'u_D', unit: 'V' },
    ],
    (g) => {
      const voltage = g.input('in1', '电压')
      const gridFreq = g.param('grid_freq', '额定频率')
      const omegaN = g.param('omega_n', 'ωn')
      const zeta = g.param('zeta', 'ζ')
      const dt = g.clock().dt
      const twoPi = g.constant(TWO_PI, '常数 2π')
      const two = g.constant(2, '常数 2')
      const eps = g.constant(1e-6, '常数 ε')
      const zero = g.constant(0, '常数 0')

      const { alpha, beta } = nestSogi(g, voltage, gridFreq, 'SOGI 正交信号发生器')

      const kp = div(g, mul(g, mul(g, zeta, two, '2ζ'), omegaN, '2ζωn'), twoPi, 'kp')
      const ki = div(g, mul(g, omegaN, omegaN, 'ωn²'), twoPi, 'ki')
      const b0 = sum(g, [[kp], [mul(g, ki, dt, 'ki·dt')]], '环路 b0')
      const b1 = gain(g, kp, -1, '环路 b1')

      const sinPrev = delayOut(g, 0, 'sin[n−1]')
      const cosPrev = delayOut(g, 0, 'cos[n−1]')
      const uQ = sum(
        g,
        [[mul(g, cosPrev, alpha, 'cos·α')], [mul(g, sinPrev, beta, 'sin·β')]],
        'u_Q',
      )
      const uD = sum(
        g,
        [[mul(g, cosPrev, beta, 'cos·β')], [mul(g, sinPrev, alpha, 'sin·α'), -1]],
        'u_D',
      )

      const mag = sqrt(
        g,
        sum(g, [[mul(g, uQ, uQ, 'u_Q²')], [mul(g, uD, uD, 'u_D²')]], 'u_Q²+u_D²'),
        '|u|',
      )
      const err = select(
        g,
        compare(g, mag, eps, 'gt', '|u|>ε'),
        div(g, uQ, mag, 'u_Q/|u|'),
        zero,
        '归一化误差',
      )

      const ylfPrev = delayOut(g, 0, 'ylf[n−1]')
      const errPrev = delayOut(g, 0, 'err[n−1]')
      const ylf = sum(
        g,
        [[ylfPrev], [mul(g, b0, err, 'b0·err')], [mul(g, b1, errPrev, 'b1·err[n−1]')]],
        '环路滤波 ylf',
      )
      g.link(ylf, ylfPrev.id, 'u')
      g.link(err, errPrev.id, 'u')

      const fo = sum(g, [[gridFreq], [ylf]], 'fo')
      const thetaStep = mul(g, mul(g, fo, twoPi, '2π·fo'), dt, 'Δθ')
      const thetaPrev = delayOut(g, 0, 'θ[n−1]')
      const thetaRaw = sum(g, [[thetaPrev], [thetaStep]], 'θ 累加')
      const thetaNext = select(
        g,
        compare(g, thetaRaw, twoPi, 'ge', 'θ≥2π'),
        sum(g, [[thetaRaw], [twoPi, -1]], 'θ−2π'),
        thetaRaw,
        'θ[0,2π)',
      )
      g.link(thetaNext, thetaPrev.id, 'u')
      const trig = sinCos(g, thetaNext, 'sin/cos（模板 LUT）', { method: 'lut' })
      g.link(trig.sin, sinPrev.id, 'u')
      g.link(trig.cos, cosPrev.id, 'u')

      const outFo = g.output('out1', 'fo')
      const outTheta = g.output('out2', 'theta')
      const outSin = g.output('out3', 'sine')
      const outCos = g.output('out4', 'cosine')
      const outUQ = g.output('out5', 'u_Q')
      const outUD = g.output('out6', 'u_D')
      g.link(fo, outFo.id, 'u')
      g.link(thetaNext, outTheta.id, 'u')
      g.link(trig.sin, outSin.id, 'u')
      g.link(trig.cos, outCos.id, 'u')
      g.link(uQ, outUQ.id, 'u')
      g.link(uD, outUD.id, 'u')
    },
    MEASURE_LIBRARY,
  )
}

function sinAnalyzer(): ComponentDefinition {
  return component(
    'builtin.diansai-sin-analyzer',
    '正弦分析器',
    '与模板 measure/ac/sin_analyzer 一致：输出端口按 sin_analyzer.h 的 out 字段顺序排列 rms、freq、amplitude、theta、rms_total、dc_offset、locked，随后是 trigger.data_ready；SOGI 中心频率取 grid_freq（对应模板 GRID_FREQUENCY）并限幅到 [min_freq, max_freq]，采样频率 measure_freq 取工程 tickRate。data_ready 按每个 tick 调用一次 Sin_Analyzer_Data_Ready() 的语义输出单 tick 触发脉冲。',
    [
      numberParam('grid_freq', '电网额定频率（GRID_FREQUENCY）', 50, 'Hz', 1, 0.1),
      numberParam('min_freq', '最小频率', 45, 'Hz', 1, 0),
      numberParam('max_freq', '最大频率', 55, 'Hz', 1, 0),
      numberParam('zcd_threshold', '最小基波有效值', 0.01, undefined, 0.001, 0),
    ],
    [{ id: 'in1', label: '采样值' }],
    [
      { id: 'out1', label: 'rms', unit: 'V' },
      { id: 'out2', label: 'freq', unit: 'Hz' },
      { id: 'out3', label: 'amplitude', unit: 'V' },
      { id: 'out4', label: 'theta', unit: 'rad' },
      { id: 'out5', label: 'rms_total', unit: 'V' },
      { id: 'out6', label: 'dc_offset', unit: 'V' },
      { id: 'out7', label: 'locked', kind: 'bool' },
      { id: 'out8', label: 'data_ready', kind: 'trigger' },
    ],
    (g) => {
      const sample = g.input('in1', '采样值')
      const gridFreq = g.param('grid_freq', '额定频率')
      const minFreq = g.param('min_freq', '最小频率')
      const maxFreq = g.param('max_freq', '最大频率')
      const threshold = g.param('zcd_threshold', '幅值门限')
      const dt = g.clock().dt
      const zero = g.constant(0, '常数 0')
      const one = g.constant(1, '常数 1')
      const two = g.constant(2, '常数 2')
      const three = g.constant(3, '常数 3')
      const four = g.constant(4, '常数 4')
      const half = g.constant(0.5, '常数 0.5')
      const invSqrt2 = g.constant(INV_SQRT2, '1/√2')
      const magEps = g.constant(1e-9, '幅值 ε')
      const twoPi = g.constant(TWO_PI, '常数 2π')

      const sogiFreq = clampSignal(g, gridFreq, minFreq, maxFreq, 'SOGI 频率限幅')
      const { alpha, beta } = nestSogi(g, sample, sogiFreq, 'SOGI 正交信号发生器')
      const magSq = sum(g, [[mul(g, alpha, alpha, 'α²')], [mul(g, beta, beta, 'β²')]], '|αβ|²')

      const thetaRaw = atan2(g, alpha, gain(g, beta, -1, '−β'), 'atan2(α,−β)')
      const thetaPlus = sum(g, [[thetaRaw], [twoPi]], 'θ+2π')
      const thetaWrapped = select(
        g,
        compare(g, thetaRaw, zero, 'lt', 'θ<0'),
        thetaPlus,
        thetaRaw,
        'θ[0,2π)',
      )
      const thetaOut = sampleHold(
        g,
        thetaWrapped,
        compare(g, magSq, magEps, 'gt', '|αβ|²>ε'),
        0,
        'θ 保持',
      )

      const alphaPrev = delay(g, alpha, 0, 'α[n−1]')
      const zc = and(
        g,
        compare(g, alphaPrev, zero, 'lt', 'α[n−1]<0'),
        compare(g, alpha, zero, 'gt', 'α>0'),
        '上升过零',
      )

      const countPrev = delayOut(g, 0, 'n[n−1]')
      const nPositive = compare(g, countPrev, zero, 'gt', 'n>0')
      const zcValid = and(g, zc, nPositive, '有效过零')
      const countNext = select(g, zcValid, one, sum(g, [[countPrev], [one]], 'n+1'), 'n[n]')
      g.link(countNext, countPrev.id, 'u')
      const n = countPrev

      const ampAcc = accumulator(g, magSq, zcValid, 0, 'Σ|αβ|²')
      const sqAcc = accumulator(g, mul(g, sample, sample, 'u²'), zcValid, 0, 'Σu²')
      const dcAcc = accumulator(g, sample, zcValid, 0, 'Σu')
      const zcAcc = accumulator(g, zcValid, null, 0, '周期计数')

      const amp = sqrt(g, div(g, ampAcc.prev, n, 'Σ|αβ|²/n'), 'amp')
      const rmsNew = mul(g, amp, invSqrt2, 'rms')
      const rmsTotalNew = sqrt(g, div(g, sqAcc.prev, n, 'Σu²/n'), 'rms_total')
      const dcNew = div(g, dcAcc.prev, n, 'dc_offset')

      const settled = compare(g, zcAcc.prev, two, 'ge', '已过 2 周期')
      const processed = and(g, zcValid, settled, '处理脉冲')

      const freqSumState = delayOut(g, 0, 'Σn 状态')
      const freqCyclesState = delayOut(g, 0, '周期数状态')
      const freqReset = and(
        g,
        processed,
        compare(g, freqCyclesState, three, 'ge', '已满 4 周期'),
        '频率更新脉冲',
      )
      const nThisCycle = select(g, processed, n, zero, '本周期 n')
      const freqSumCalc = sum(g, [[freqSumState], [nThisCycle]], 'Σn + n')
      const freqAvgNew = div(g, four, mul(g, freqSumCalc, dt, '总时长'), 'freq')
      const freqSumNext = select(
        g,
        freqReset,
        zero,
        sum(g, [[freqSumState], [nThisCycle]], 'Σn 累加'),
        'Σn 下一状态',
      )
      const freqCyclesNext = select(
        g,
        freqReset,
        zero,
        sum(g, [[freqCyclesState], [processed]], '周期数累加'),
        '周期数下一状态',
      )
      g.link(freqSumNext, freqSumState.id, 'u')
      g.link(freqCyclesNext, freqCyclesState.id, 'u')
      const freqAvg = sampleHold(g, freqAvgNew, freqReset, { $param: 'grid_freq' }, 'freq 保持')
      const freqValid = sampleHold(g, one, freqReset, 0, '频率有效')

      const valid = and(
        g,
        and(
          g,
          compare(g, freqAvg, minFreq, 'ge', 'freq≥min'),
          compare(g, maxFreq, freqAvg, 'ge', 'freq≤max'),
          '频率范围',
        ),
        and(
          g,
          compare(g, mul(g, amp, invSqrt2, 'amp rms'), threshold, 'ge', '幅值过门限'),
          compare(g, freqValid, half, 'ge', '频率已锁定'),
          '幅值有效',
        ),
        'valid',
      )
      const lockedValue = sampleHold(g, valid, processed, 0, 'locked 保持')
      const outputUpdate = pulse(
        g,
        and(g, processed, valid, '输出更新'),
        'rising',
        'data_ready 脉冲器',
      )

      const outRms = g.output('out1', 'rms')
      const outFreq = g.output('out2', 'freq')
      const outAmp = g.output('out3', 'amplitude')
      const outTheta = g.output('out4', 'theta')
      const outRmsTotal = g.output('out5', 'rms_total')
      const outDc = g.output('out6', 'dc_offset')
      const outLocked = g.output('out7', 'locked')
      const outReady = g.output('out8', 'data_ready')

      g.link(sampleHold(g, rmsNew, outputUpdate, 0, 'rms 保持'), outRms.id, 'u')
      g.link(sampleHold(g, freqAvg, outputUpdate, 0, 'freq 输出'), outFreq.id, 'u')
      g.link(sampleHold(g, amp, outputUpdate, 0, 'amplitude 保持'), outAmp.id, 'u')
      g.link(thetaOut, outTheta.id, 'u')
      g.link(sampleHold(g, rmsTotalNew, outputUpdate, 0, 'rms_total 保持'), outRmsTotal.id, 'u')
      g.link(sampleHold(g, dcNew, outputUpdate, 0, 'dc 保持'), outDc.id, 'u')
      g.link(lockedValue, outLocked.id, 'u')
      g.link(outputUpdate, outReady.id, 'u')
    },
    MEASURE_LIBRARY,
  )
}

function powerMeter(): ComponentDefinition {
  return component(
    'builtin.diansai-power-meter',
    '单相功率计',
    '与模板 measure/ac/power_meter 一致：电压、电流各一路 SOGI，按电压基波整周期平均。输出端口按 power_meter.h 的 out 字段顺序排列 active_power、reactive_power、apparent_power、power_factor、rms_voltage、rms_current、freq、locked，随后是 trigger.data_ready；SOGI 中心频率取 grid_freq（对应模板 GRID_FREQUENCY）并限幅到 [min_freq, max_freq]，采样频率 sample_freq 取工程 tickRate。data_ready 按每个 tick 调用一次 Power_Meter_Data_Ready() 的语义输出单 tick 触发脉冲。',
    [
      numberParam('grid_freq', '电网额定频率（GRID_FREQUENCY）', 50, 'Hz', 1, 0.1),
      numberParam('min_freq', '最小频率', 45, 'Hz', 1, 0),
      numberParam('max_freq', '最大频率', 55, 'Hz', 1, 0),
    ],
    [
      { id: 'in1', label: 'voltage_sample（电压）' },
      { id: 'in2', label: 'current_sample（电流）' },
    ],
    [
      { id: 'out1', label: 'active_power', unit: 'W' },
      { id: 'out2', label: 'reactive_power', unit: 'var' },
      { id: 'out3', label: 'apparent_power', unit: 'VA' },
      { id: 'out4', label: 'power_factor' },
      { id: 'out5', label: 'rms_voltage', unit: 'V' },
      { id: 'out6', label: 'rms_current', unit: 'A' },
      { id: 'out7', label: 'freq', unit: 'Hz' },
      { id: 'out8', label: 'locked', kind: 'bool' },
      { id: 'out9', label: 'data_ready', kind: 'trigger' },
    ],
    (g) => {
      const v = g.input('in1', '电压')
      const i = g.input('in2', '电流')
      const gridFreq = g.param('grid_freq', '额定频率')
      const minFreq = g.param('min_freq', '最小频率')
      const maxFreq = g.param('max_freq', '最大频率')
      const dt = g.clock().dt
      const zero = g.constant(0, '常数 0')
      const one = g.constant(1, '常数 1')
      const two = g.constant(2, '常数 2')
      const three = g.constant(3, '常数 3')
      const four = g.constant(4, '常数 4')
      const half = g.constant(0.5, '常数 0.5')
      const eps = g.constant(1e-6, '幅值 ε')

      const sogiFreq = clampSignal(g, gridFreq, minFreq, maxFreq, 'SOGI 频率限幅')
      const voltage = nestSogi(g, v, sogiFreq, '电压 SOGI')
      const current = nestSogi(g, i, sogiFreq, '电流 SOGI')

      const pInst = sum(
        g,
        [
          [mul(g, voltage.alpha, current.alpha, 'vα·iα')],
          [mul(g, voltage.beta, current.beta, 'vβ·iβ')],
        ],
        '瞬时 p',
      )
      const qInst = sum(
        g,
        [
          [mul(g, voltage.beta, current.alpha, 'vβ·iα')],
          [mul(g, voltage.alpha, current.beta, 'vα·iβ'), -1],
        ],
        '瞬时 q',
      )
      const vMagSq = sum(
        g,
        [
          [mul(g, voltage.alpha, voltage.alpha, 'vα²')],
          [mul(g, voltage.beta, voltage.beta, 'vβ²')],
        ],
        '|vαβ|²',
      )
      const iMagSq = sum(
        g,
        [
          [mul(g, current.alpha, current.alpha, 'iα²')],
          [mul(g, current.beta, current.beta, 'iβ²')],
        ],
        '|iαβ|²',
      )

      const vAlphaPrev = delay(g, voltage.alpha, 0, 'vα[n−1]')
      const zc = and(
        g,
        compare(g, vAlphaPrev, zero, 'lt', 'vα[n−1]<0'),
        compare(g, voltage.alpha, zero, 'gt', 'vα>0'),
        '电压上升过零',
      )

      const countPrev = delayOut(g, 0, 'n[n−1]')
      const nPositive = compare(g, countPrev, zero, 'gt', 'n>0')
      const zcValid = and(g, zc, nPositive, '有效过零')
      const countNext = select(g, zcValid, one, sum(g, [[countPrev], [one]], 'n+1'), 'n[n]')
      g.link(countNext, countPrev.id, 'u')
      const n = countPrev

      const pAcc = accumulator(g, pInst, zcValid, 0, 'Σp')
      const qAcc = accumulator(g, qInst, zcValid, 0, 'Σq')
      const vSqAcc = accumulator(g, vMagSq, zcValid, 0, 'Σ|vαβ|²')
      const iSqAcc = accumulator(g, iMagSq, zcValid, 0, 'Σ|iαβ|²')
      const zcAcc = accumulator(g, zcValid, null, 0, '周期计数')

      const twoN = mul(g, two, n, '2n')
      const pNew = mul(g, half, div(g, pAcc.prev, n, 'Σp/n'), 'P')
      const qNew = mul(g, half, div(g, qAcc.prev, n, 'Σq/n'), 'Q')
      const vRmsNew = sqrt(g, div(g, vSqAcc.prev, twoN, 'Σv²/(2n)'), 'Vrms')
      const iRmsNew = sqrt(g, div(g, iSqAcc.prev, twoN, 'Σi²/(2n)'), 'Irms')
      const sNew = mul(g, vRmsNew, iRmsNew, 'S')
      const pfNew = select(
        g,
        compare(g, sNew, eps, 'gt', 'S>ε'),
        div(g, pNew, sNew, 'P/S'),
        zero,
        'PF',
      )

      const settled = compare(g, zcAcc.prev, two, 'ge', '已过 2 周期')
      const processed = and(g, zcValid, settled, '处理脉冲')

      const freqSumState = delayOut(g, 0, 'Σn 状态')
      const freqCyclesState = delayOut(g, 0, '周期数状态')
      const freqReset = and(
        g,
        processed,
        compare(g, freqCyclesState, three, 'ge', '已满 4 周期'),
        '频率更新脉冲',
      )
      const nThisCycle = select(g, processed, n, zero, '本周期 n')
      const freqSumCalc = sum(g, [[freqSumState], [nThisCycle]], 'Σn + n')
      const freqAvgNew = div(g, four, mul(g, freqSumCalc, dt, '总时长'), 'freq')
      const freqSumNext = select(
        g,
        freqReset,
        zero,
        sum(g, [[freqSumState], [nThisCycle]], 'Σn 累加'),
        'Σn 下一状态',
      )
      const freqCyclesNext = select(
        g,
        freqReset,
        zero,
        sum(g, [[freqCyclesState], [processed]], '周期数累加'),
        '周期数下一状态',
      )
      g.link(freqSumNext, freqSumState.id, 'u')
      g.link(freqCyclesNext, freqCyclesState.id, 'u')
      const freqAvg = sampleHold(g, freqAvgNew, freqReset, { $param: 'grid_freq' }, 'freq 保持')
      const freqValid = sampleHold(g, one, freqReset, 0, '频率有效')

      const valid = and(
        g,
        and(
          g,
          compare(g, freqAvg, minFreq, 'ge', 'freq≥min'),
          compare(g, maxFreq, freqAvg, 'ge', 'freq≤max'),
          '频率范围',
        ),
        and(
          g,
          compare(g, vRmsNew, eps, 'gt', 'Vrms>ε'),
          and(
            g,
            compare(g, iRmsNew, eps, 'gt', 'Irms>ε'),
            compare(g, freqValid, half, 'ge', '频率已锁定'),
            '电流与锁定',
          ),
          '幅值与锁定',
        ),
        'valid',
      )
      const lockedValue = sampleHold(g, valid, processed, 0, 'locked 保持')
      const outputUpdate = pulse(
        g,
        and(g, processed, valid, '输出更新'),
        'rising',
        'data_ready 脉冲器',
      )

      const outP = g.output('out1', 'active_power')
      const outQ = g.output('out2', 'reactive_power')
      const outS = g.output('out3', 'apparent_power')
      const outPf = g.output('out4', 'power_factor')
      const outVrms = g.output('out5', 'rms_voltage')
      const outIrms = g.output('out6', 'rms_current')
      const outFreq = g.output('out7', 'freq')
      const outLocked = g.output('out8', 'locked')
      const outReady = g.output('out9', 'data_ready')

      g.link(sampleHold(g, pNew, outputUpdate, 0, 'P 保持'), outP.id, 'u')
      g.link(sampleHold(g, qNew, outputUpdate, 0, 'Q 保持'), outQ.id, 'u')
      g.link(sampleHold(g, sNew, outputUpdate, 0, 'S 保持'), outS.id, 'u')
      g.link(sampleHold(g, pfNew, outputUpdate, 0, 'PF 保持'), outPf.id, 'u')
      g.link(sampleHold(g, vRmsNew, outputUpdate, 0, 'Vrms 保持'), outVrms.id, 'u')
      g.link(sampleHold(g, iRmsNew, outputUpdate, 0, 'Irms 保持'), outIrms.id, 'u')
      g.link(sampleHold(g, freqAvg, outputUpdate, 0, 'freq 输出'), outFreq.id, 'u')
      g.link(lockedValue, outLocked.id, 'u')
      g.link(outputUpdate, outReady.id, 'u')
    },
    MEASURE_LIBRARY,
  )
}

function dcMeter(): ComponentDefinition {
  return component(
    'builtin.diansai-dc-meter',
    'DC Meter 直流测量',
    '与模板 measure/dc/dc_meter 一致：window_size>0 时按窗口统计 average、ripple、min_value、max_value；window_size=0 时无限窗口逐点更新。',
    [numberParam('window_size', '窗口点数（0=无限）', 1000, undefined, 1, 0)],
    [{ id: 'in1', label: '采样值' }],
    [
      { id: 'out1', label: 'average' },
      { id: 'out2', label: 'ripple' },
      { id: 'out3', label: 'min_value' },
      { id: 'out4', label: 'max_value' },
      { id: 'out5', label: 'data_ready', kind: 'trigger' },
    ],
    (g) => {
      const sample = g.input('in1', '采样值')
      const windowSize = g.param('window_size', '窗口点数')
      const zero = g.constant(0, '常数 0')
      const one = g.constant(1, '常数 1')

      const countPrev = delayOut(g, 0, 'count[n−1]')
      const averagePrev = delayOut(g, 0, 'average[n−1]')
      const minPrev = delayOut(g, 0, 'min[n−1]')
      const maxPrev = delayOut(g, 0, 'max[n−1]')

      const countNext = sum(g, [[countPrev], [one]], 'count')
      const averageDelta = sum(g, [[sample], [averagePrev, -1]], 'sample−average')
      const averageNext = sum(
        g,
        [[averagePrev], [div(g, averageDelta, countNext, '/count')]],
        'average',
      )

      const firstSample = compare(g, countPrev, zero, 'eq', 'count==0')
      const minCandidateId = g.add('min', 'min 候选')
      g.link(minPrev, minCandidateId, 'a')
      g.link(sample, minCandidateId, 'b')
      const maxCandidateId = g.add('max', 'max 候选')
      g.link(maxPrev, maxCandidateId, 'a')
      g.link(sample, maxCandidateId, 'b')
      const minNext = select(g, firstSample, sample, { id: minCandidateId, port: 'y' }, 'min_value')
      const maxNext = select(g, firstSample, sample, { id: maxCandidateId, port: 'y' }, 'max_value')

      const infiniteWindow = compare(g, windowSize, zero, 'eq', 'window=0')
      const windowFull = compare(g, countNext, windowSize, 'ge', 'count>=window')
      const resetWindow = select(g, infiniteWindow, zero, windowFull, '有限窗口复位')
      const ready = select(g, infiniteWindow, one, windowFull, 'data_ready')

      const countStateNext = select(g, resetWindow, zero, countNext, 'count 下一状态')
      const averageStateNext = select(g, resetWindow, zero, averageNext, 'average 下一状态')
      const minStateNext = select(g, resetWindow, zero, minNext, 'min 下一状态')
      const maxStateNext = select(g, resetWindow, zero, maxNext, 'max 下一状态')
      g.link(countStateNext, countPrev.id, 'u')
      g.link(averageStateNext, averagePrev.id, 'u')
      g.link(minStateNext, minPrev.id, 'u')
      g.link(maxStateNext, maxPrev.id, 'u')

      const outputAveragePrev = delayOut(g, 0, 'average 输出保持')
      const outputRipplePrev = delayOut(g, 0, 'ripple 输出保持')
      const outputMinPrev = delayOut(g, 0, 'min 输出保持')
      const outputMaxPrev = delayOut(g, 0, 'max 输出保持')
      const rippleNext = sum(g, [[maxNext], [minNext, -1]], 'ripple')
      const outputAverage = select(g, ready, averageNext, outputAveragePrev, 'average 输出')
      const outputRipple = select(g, ready, rippleNext, outputRipplePrev, 'ripple 输出')
      const outputMin = select(g, ready, minNext, outputMinPrev, 'min_value 输出')
      const outputMax = select(g, ready, maxNext, outputMaxPrev, 'max_value 输出')
      g.link(outputAverage, outputAveragePrev.id, 'u')
      g.link(outputRipple, outputRipplePrev.id, 'u')
      g.link(outputMin, outputMinPrev.id, 'u')
      g.link(outputMax, outputMaxPrev.id, 'u')

      const outAverage = g.output('out1', 'average')
      const outRipple = g.output('out2', 'ripple')
      const outMin = g.output('out3', 'min_value')
      const outMax = g.output('out4', 'max_value')
      const outReady = g.output('out5', 'data_ready')
      g.link(outputAverage, outAverage.id, 'u')
      g.link(outputRipple, outRipple.id, 'u')
      g.link(outputMin, outMin.id, 'u')
      g.link(outputMax, outMax.id, 'u')
      g.link(pulse(g, ready, 'level', 'data_ready 电平'), outReady.id, 'u')
    },
    MEASURE_LIBRARY,
  )
}

function mpptController(): ComponentDefinition {
  return component(
    'builtin.diansai-mppt',
    'MPPT 扰动观察法',
    '与模板 control/dc/mppt 一致：每 period 拍比较输入功率，功率下降则反转扰动方向；占空比限制在 min_duty..max_duty。',
    [
      numberParam('step', '扰动步长', 0.01, undefined, 0.001, 0),
      numberParam('min_duty', '占空比下限', 0, undefined, 0.01, 0),
      numberParam('max_duty', '占空比上限', 1, undefined, 0.01, 0),
      numberParam('period', '扰动周期（tick）', 1000, undefined, 1, 1),
    ],
    [
      { id: 'v_in', label: 'v_in（输入电压）' },
      { id: 'i_in', label: 'i_in（输入电流）' },
    ],
    [{ id: 'out', label: 'out' }],
    (g) => {
      const voltage = g.input('v_in', '输入电压')
      const current = g.input('i_in', '输入电流')
      const step = g.param('step', '扰动步长')
      const period = g.param('period', '扰动周期')
      const zero = g.constant(0, '常数 0')

      const dutyPrev = delayOut(g, { $param: 'min_duty' }, 'duty[n−1]')
      const directionPrev = delayOut(g, 1, 'direction[n−1]')
      const powerPrev = delayOut(g, 0, 'prev_power[n−1]')
      const countPrev = delayOut(g, 0, 'count[n−1]')

      const power = mul(g, voltage, current, '输入功率')
      const countNext = sum(g, [[countPrev], [g.constant(1, '常数 1')]], 'count')
      const periodElapsed = compare(g, countNext, period, 'ge', 'count>=period')
      const powerDown = compare(g, power, powerPrev, 'lt', '功率下降')
      const directionCandidate = select(
        g,
        powerDown,
        gain(g, directionPrev, -1, '−direction'),
        directionPrev,
        '反向判断',
      )
      const directionNext = select(g, periodElapsed, directionCandidate, directionPrev, 'direction')
      const dutyStep = mul(g, directionNext, step, 'direction·step')
      const dutyRaw = sum(g, [[dutyPrev], [dutyStep]], 'duty 扰动')
      const dutyClamped = saturation(
        g,
        dutyRaw,
        { $param: 'min_duty' },
        { $param: 'max_duty' },
        '占空比限幅',
      )
      const dutyNext = select(g, periodElapsed, dutyClamped, dutyPrev, 'duty')
      const powerNext = select(g, periodElapsed, power, powerPrev, 'prev_power')
      const countStateNext = select(g, periodElapsed, zero, countNext, 'count 下一状态')

      g.link(countStateNext, countPrev.id, 'u')
      g.link(dutyNext, dutyPrev.id, 'u')
      g.link(directionNext, directionPrev.id, 'u')
      g.link(powerNext, powerPrev.id, 'u')

      const out = g.output('out', 'out')
      g.link(dutyNext, out.id, 'u')
    },
    CONTROL_LIBRARY,
  )
}

/**
 * SPWM 调制器：与模板 control/ac/spwm 一致。
 * duty = clamp(0.5 + 0.5·amplitude·Sin_Lut_Get(theta), 0.02, 0.98)，
 * 每拍输出本拍 theta 后推进相位并回绕。每个 PWM 周期调用一次；
 * 仿真中请让 tickRate 与 pwm_freq 保持一致。
 */
function spwmComponent(): ComponentDefinition {
  return component(
    'builtin.diansai-spwm',
    'SPWM 调制器',
    '与模板 control/ac/spwm 一致：纯调制器，不含测量与控制器。duty = clamp(0.5 + 0.5·amplitude·Sin_Lut_Get(theta), 0.02, 0.98)，每拍输出本拍 theta 后推进相位并回绕；按 pwm_freq 节奏调用（仿真中 tickRate 应等于 pwm_freq）。amp 对应 SPWM_Set_Amplitude，freq 对应 SPWM_Set_Frequency，打开 phase_sync 后外部 phase 对应 SPWM_Set_Phase。',
    [
      numberParam('pwm_freq', 'PWM 载波频率', 20000, 'Hz', 1000),
      {
        id: 'phase_sync',
        label: '外部相位同步',
        kind: 'boolean',
        defaultValue: false,
        help: '打开后每拍用外部 phase 输入覆盖相位累加器（对应 SPWM_Set_Phase）',
      },
    ],
    [
      { id: 'amp', label: '调制比', unit: '0~1' },
      { id: 'freq', label: '输出频率', unit: 'Hz' },
      { id: 'phase', label: '外部相位', unit: 'rad', optional: true },
    ],
    [
      { id: 'duty', label: 'duty' },
      { id: 'theta', label: 'theta', unit: 'rad' },
    ],
    (g) => {
      const amp = g.input('amp', '调制比')
      const freq = g.input('freq', '输出频率')
      const phaseInput = g.input('phase', '外部相位')
      const pwmFreq = g.param('pwm_freq', 'PWM 载波频率')
      const phaseSync = g.param('phase_sync', '外部相位同步')
      const twoPi = g.constant(TWO_PI, '常数 2π')
      const half = g.constant(0.5, '常数 0.5')

      const amplitude = saturation(g, amp, 0, 1, '调制比限幅')
      const omega = mul(g, freq, twoPi, '2π·freq')
      const delta = div(g, omega, pwmFreq, '相位增量 delta')

      const thetaState = delayOut(g, 0, 'theta')
      const normalizedPhaseId = g.add('mod', '外部相位归一化')
      g.link(phaseInput, normalizedPhaseId, 'a')
      g.link(twoPi, normalizedPhaseId, 'b')
      const normalizedPhase: Sig = { id: normalizedPhaseId, port: 'y' }
      const phaseSource = select(g, phaseSync, normalizedPhase, thetaState, '相位来源')
      const lookup = sinCos(g, phaseSource, 'Sin_Lut_Get', { method: 'lut' })

      const ampSin = mul(g, amplitude, lookup.sin, 'amplitude·sin(theta)')
      const scaled = mul(g, ampSin, half, '0.5·amplitude·sin(theta)')
      const dutyRaw = sum(g, [[half], [scaled]], '占空比')
      const duty = saturation(g, dutyRaw, 0.02, 0.98, '占空比限幅')

      const thetaSum = sum(g, [[phaseSource], [delta]], 'theta+delta')
      const thetaWrapped = sum(g, [[thetaSum], [twoPi, -1]], 'theta+delta−2π')
      const shouldWrap = compare(g, thetaSum, twoPi, 'ge', 'theta>=2π')
      const thetaNext = select(g, shouldWrap, thetaWrapped, thetaSum, '相位回绕')
      g.link(thetaNext, thetaState.id, 'u')

      const outDuty = g.output('duty', 'duty')
      g.link(duty, outDuty.id, 'u')
      const outTheta = g.output('theta', 'theta')
      g.link(phaseSource, outTheta.id, 'u')
    },
    CONTROL_LIBRARY,
  )
}

function pController(): ComponentDefinition {
  return component(
    'builtin.diansai-p',
    'P 控制器',
    '位置式比例控制器：u = clamp(Kp·(r−y), out_min, out_max)。',
    [
      numberParam('kp', 'Kp', 1, undefined, 0.01),
      numberParam('out_min', '输出下限', -10, undefined, 0.1),
      numberParam('out_max', '输出上限', 10, undefined, 0.1),
    ],
    [
      { id: 'r', label: 'r' },
      { id: 'y', label: 'y' },
    ],
    [{ id: 'out', label: 'out' }],
    (g) => {
      const reference = g.input('r', 'r')
      const measurement = g.input('y', 'y')
      const kp = g.param('kp', 'Kp')
      const error = sum(g, [[reference], [measurement, -1]], '误差 e')
      const output = saturation(
        g,
        mul(g, kp, error, 'Kp·e'),
        { $param: 'out_min' },
        { $param: 'out_max' },
        '输出限幅',
      )
      const out = g.output('out', 'out')
      g.link(output, out.id, 'u')
    },
    CONTROL_LIBRARY,
  )
}

function piController(): ComponentDefinition {
  return component(
    'builtin.diansai-pi',
    'PI 控制器',
    '与模板 control/common/pid 一致：Δu = Kp·Δe + Ki·e，u += Δu 后限幅；Ki 按每次调用计，不乘 dt。',
    [
      numberParam('kp', 'Kp', 1, undefined, 0.01),
      numberParam('ki', 'Ki', 50, undefined, 0.1),
      numberParam('out_min', '输出下限', -10, undefined, 0.1),
      numberParam('out_max', '输出上限', 10, undefined, 0.1),
      numberParam('initial_output', '初始输出', 0, undefined, 0.1),
    ],
    [
      { id: 'r', label: 'r' },
      { id: 'y', label: 'y' },
    ],
    [{ id: 'out', label: 'out' }],
    (g) => {
      const reference = g.input('r', 'r')
      const measurement = g.input('y', 'y')
      const kp = g.param('kp', 'Kp')
      const ki = g.param('ki', 'Ki')
      const error = sum(g, [[reference], [measurement, -1]], '误差 e')
      const previousError = delay(g, error, 0, 'e[n−1]')
      const delta = sum(
        g,
        [
          [mul(g, kp, sum(g, [[error], [previousError, -1]], 'Δe'), 'Kp·Δe')],
          [mul(g, ki, error, 'Ki·e')],
        ],
        'Δu',
      )
      const previousOutput = delayOut(g, { $param: 'initial_output' }, 'u[n−1]')
      const output = saturation(
        g,
        sum(g, [[previousOutput], [delta]], 'u[n]'),
        { $param: 'out_min' },
        { $param: 'out_max' },
        '输出限幅',
      )
      g.link(output, previousOutput.id, 'u')
      const out = g.output('out', 'out')
      g.link(output, out.id, 'u')
    },
    CONTROL_LIBRARY,
  )
}

function incrementalPidComponent(
  id: string,
  name: string,
  description: string,
  withIntegral: boolean,
): ComponentDefinition {
  const params: ComponentParam[] = [
    numberParam('kp', 'Kp', 1, undefined, 0.01),
    ...(withIntegral ? [numberParam('ki', 'Ki', 50, undefined, 0.1)] : []),
    numberParam('kd', 'Kd（二阶差分增益）', 0.001, undefined, 0.001),
    numberParam('out_min', '输出下限', -10, undefined, 0.1),
    numberParam('out_max', '输出上限', 10, undefined, 0.1),
    numberParam('initial_output', '初始输出', 0, undefined, 0.1),
  ]

  return component(
    id,
    name,
    description,
    params,
    [
      { id: 'r', label: 'r' },
      { id: 'y', label: 'y' },
    ],
    [{ id: 'out', label: 'out' }],
    (g) => {
      const reference = g.input('r', 'r')
      const measurement = g.input('y', 'y')
      const kp = g.param('kp', 'Kp')
      const kd = g.param('kd', 'Kd')
      const zero = g.constant(0, '常数 0')
      const one = g.constant(1, '常数 1')
      const two = g.constant(2, '常数 2')
      const ki = withIntegral ? g.param('ki', 'Ki') : g.constant(0, 'Ki=0')

      const error = sum(g, [[reference], [measurement, -1]], '误差 e')
      const previousError = delay(g, error, 0, 'e[n−1]')
      const previousPreviousError = delay(g, previousError, 0, 'e[n−2]')
      const errorDelta = sum(g, [[error], [previousError, -1]], 'Δe')
      const secondDifference = sum(
        g,
        [[error], [previousError, -2], [previousPreviousError, 1]],
        'e[n]−2e[n−1]+e[n−2]',
      )

      const countPrev = delayOut(g, 0, 'count[n−1]')
      const countNext = sum(g, [[countPrev], [one]], 'count+1')
      const countStateNext = select(
        g,
        compare(g, countPrev, two, 'lt', 'count<2'),
        countNext,
        two,
        'count',
      )
      const derivativeEnabled = and(
        g,
        compare(g, countPrev, two, 'ge', 'count>=2'),
        compare(g, kd, zero, 'ne', 'Kd≠0'),
        '微分使能',
      )
      const derivative = select(
        g,
        derivativeEnabled,
        mul(g, kd, secondDifference, 'Kd·二阶差分'),
        zero,
        'D 项',
      )

      const delta = sum(
        g,
        [[mul(g, kp, errorDelta, 'Kp·Δe')], [mul(g, ki, error, 'Ki·e')], [derivative]],
        'Δu',
      )

      const previousOutput = delayOut(g, { $param: 'initial_output' }, 'u[n−1]')
      const output = saturation(
        g,
        sum(g, [[previousOutput], [delta]], 'u[n]'),
        { $param: 'out_min' },
        { $param: 'out_max' },
        '输出限幅',
      )
      g.link(output, previousOutput.id, 'u')
      g.link(countStateNext, countPrev.id, 'u')
      const out = g.output('out', 'out')
      g.link(output, out.id, 'u')
    },
    CONTROL_LIBRARY,
  )
}

function pdController(): ComponentDefinition {
  return incrementalPidComponent(
    'builtin.diansai-pd',
    'PD 控制器',
    '与模板 control/common/pid 一致：Δu = Kp·Δe + Kd·(e−2e[n−1]+e[n−2])，D 为误差二阶差分，不除以 dt；前两拍 D=0。',
    false,
  )
}

function pidController(): ComponentDefinition {
  return incrementalPidComponent(
    'builtin.diansai-pid',
    'PID 控制器',
    '与模板 control/common/pid 一致：Δu = Kp·Δe + Ki·e + Kd·(e−2e[n−1]+e[n−2])，D 为误差二阶差分，不除以 dt；前两拍 D=0。',
    true,
  )
}

function resonantController(kind: 'pr' | 'qpr'): ComponentDefinition {
  const isQpr = kind === 'qpr'
  const params: ComponentParam[] = [
    numberParam('kp', 'Kp', 1, undefined, 0.01),
    numberParam('kr', 'Kr', 100, undefined, 1),
    numberParam('f0', '谐振频率 f0', 50, 'Hz', 1, 0),
    ...(isQpr ? [numberParam('wc', '带宽 wc', 5, 'Hz', 0.1, 0)] : []),
    numberParam('out_min', '输出下限', -10, undefined, 0.1),
    numberParam('out_max', '输出上限', 10, undefined, 0.1),
  ]

  return component(
    isQpr ? 'builtin.diansai-qpr' : 'builtin.diansai-pr',
    isQpr ? 'QPR 控制器' : 'PR 控制器',
    isQpr
      ? '与模板 control/ac/qpr 一致：G(s) = Kp + 2·Kr·wc·s / (s² + 2·wc·s + w0²)，Tustin 离散。'
      : '理想比例谐振：G(s) = Kp + 2·Kr·s / (s² + w0²)，Tustin 离散。',
    params,
    [
      { id: 'r', label: 'r' },
      { id: 'y', label: 'y' },
    ],
    [{ id: 'out', label: 'out' }],
    (g) => {
      const reference = g.input('r', 'r')
      const measurement = g.input('y', 'y')
      const kp = g.param('kp', 'Kp')
      const kr = g.param('kr', 'Kr')
      const f0 = g.param('f0', 'f0')
      const one = g.constant(1, '常数 1')
      const two = g.constant(2, '常数 2')
      const dt = g.clock().dt
      const error = sum(g, [[reference], [measurement, -1]], '误差 e')
      const k = div(g, two, dt, 'k=2fs')
      const w0 = gain(g, f0, TWO_PI, 'ω0=2πf0')
      // 将 Tustin 系数分子分母同除 k²，避免 20 kHz 下 a0 ~ 1.6e9 的大中间量。
      // 代数上与模板 QPR_Init / ResonantController 的系数完全等价。
      const kn = div(g, w0, k, 'ω0/k')
      const knSq = mul(g, kn, kn, '(ω0/k)²')

      let b0: Sig
      let a1: Sig
      let a2: Sig

      if (isQpr) {
        const wc = gain(g, g.param('wc', 'wc'), TWO_PI, 'ωc=2πwc')
        const wcn = div(g, wc, k, 'ωc/k')
        const invDenom = div(
          g,
          one,
          sum(g, [[one], [gain(g, wcn, 2, '2ωc/k')], [knSq]], '1+2wc/k+(ω0/k)²'),
          '1/denom',
        )
        b0 = mul(g, mul(g, gain(g, kr, 2, '2Kr'), wcn, '2Kr·wc/k'), invDenom, 'b0')
        a1 = mul(
          g,
          mul(g, sum(g, [[knSq], [one, -1]], '(ω0/k)²−1'), two, '2((ω0/k)²−1)'),
          invDenom,
          'a1',
        )
        a2 = mul(
          g,
          sum(g, [[one], [gain(g, wcn, 2, '2ωc/k'), -1], [knSq]], '1−2wc/k+(ω0/k)²'),
          invDenom,
          'a2',
        )
      } else {
        const invDenom = div(g, one, sum(g, [[one], [knSq]], '1+(ω0/k)²'), '1/denom')
        b0 = mul(g, div(g, gain(g, kr, 2, '2Kr'), k, '2Kr/k'), invDenom, 'b0')
        a1 = mul(
          g,
          mul(g, sum(g, [[knSq], [one, -1]], '(ω0/k)²−1'), two, '2((ω0/k)²−1)'),
          invDenom,
          'a1',
        )
        a2 = one
      }

      const b2 = gain(g, b0, -1, 'b2')
      const error1 = delay(g, error, 0, 'e[n−1]')
      const error2 = delay(g, error1, 0, 'e[n−2]')
      const resonance1 = delayOut(g, 0, 'r[n−1]')
      const resonance2 = delay(g, resonance1, 0, 'r[n−2]')
      const resonance = sum(
        g,
        [
          [mul(g, b0, error, 'b0·e')],
          [mul(g, b2, error2, 'b2·e[n−2]')],
          [mul(g, a1, resonance1, 'a1·r[n−1]'), -1],
          [mul(g, a2, resonance2, 'a2·r[n−2]'), -1],
        ],
        '谐振 r[n]',
      )
      g.link(resonance, resonance1.id, 'u')

      const output = saturation(
        g,
        sum(g, [[mul(g, kp, error, 'Kp·e')], [resonance]], 'Kp·e+r'),
        { $param: 'out_min' },
        { $param: 'out_max' },
        '输出限幅',
      )
      const out = g.output('out', 'out')
      g.link(output, out.id, 'u')
    },
    CONTROL_LIBRARY,
  )
}

function lpfFilter(): ComponentDefinition {
  return component(
    'builtin.diansai-lpf',
    '一阶低通滤波',
    '与模板 dsp/lpf 一致：y[n] = y[n−1] + α·(x[n]−y[n−1])，α = 1 − exp(−2π·cutoff_freq / sample_freq)，采样频率取工程 tickRate；状态 y1 不截断，仅输出限幅。',
    [
      numberParam('cutoff_freq', '截止频率', 100, 'Hz', 1, 0.01),
      numberParam('out_min', '输出下限', -1e6, undefined, 1),
      numberParam('out_max', '输出上限', 1e6, undefined, 1),
      numberParam('initial_value', '初始值', 0, undefined, 0.1),
    ],
    [{ id: 'x', label: 'x' }],
    [{ id: 'out', label: 'out' }],
    (g) => {
      const x = g.input('x', 'x')
      const cutoff = g.param('cutoff_freq', '截止频率')
      const dt = g.clock().dt
      const omegaDt = mul(g, gain(g, cutoff, TWO_PI, '2π·cutoff'), dt, '2π·cutoff·dt')
      const exponent = gain(g, omegaDt, -1, '−2π·cutoff·dt')
      const expId = g.add('exp', 'e^(−2π·fc·dt)')
      g.link(exponent, expId, 'u')
      const decay: Sig = { id: expId, port: 'y' }
      const one = g.constant(1, '常数 1')
      const alpha = sum(g, [[one], [decay, -1]], 'α=1−e^…')

      const yPrev = delayOut(g, { $param: 'initial_value' }, 'y[n−1]')
      const diff = sum(g, [[x], [yPrev, -1]], 'x−y[n−1]')
      const yRaw = sum(g, [[yPrev], [mul(g, alpha, diff, 'α·差')]], 'y[n]')
      g.link(yRaw, yPrev.id, 'u')

      const outputLimit = saturation(
        g,
        yRaw,
        { $param: 'out_min' },
        { $param: 'out_max' },
        '输出限幅',
      )
      const out = g.output('out', 'out')
      g.link(outputLimit, out.id, 'u')
    },
    FILTER_LIBRARY,
  )
}

function notchFilter(): ComponentDefinition {
  return component(
    'builtin.diansai-notch',
    '二阶陷波滤波',
    '与模板 dsp/notch 一致：H(z) = (b0+b1·z⁻¹+b2·z⁻²)/(1+a1·z⁻¹+a2·z⁻²)，中心频率处增益严格为 0；采样频率取工程 tickRate。',
    [
      numberParam('freq', '陷波中心频率', 50, 'Hz', 1, 0.01),
      numberParam('q', '品质因数 Q', 30, undefined, 1, 0.1),
      numberParam('initial_value', '初始值', 0, undefined, 0.1),
    ],
    [{ id: 'x', label: 'x' }],
    [{ id: 'out', label: 'out' }],
    (g) => {
      const x = g.input('x', 'x')
      const freq = g.param('freq', '陷波中心频率')
      const q = g.param('q', 'Q')
      const dt = g.clock().dt
      const one = g.constant(1, '常数 1')
      const two = g.constant(2, '常数 2')
      const w0 = mul(g, gain(g, freq, TWO_PI, '2π·freq'), dt, 'ω0')
      const trig = sinCos(g, w0, 'sin/cos ω0')
      const alpha = div(g, trig.sin, mul(g, q, two, '2Q'), 'α')
      const invA0 = div(g, one, sum(g, [[one], [alpha]], '1+α'), '1/a0')
      const b1 = mul(g, gain(g, trig.cos, -2, '−2cos'), invA0, 'b1')
      const a2 = mul(g, sum(g, [[one], [alpha, -1]], '1−α'), invA0, 'a2')

      const x1 = delay(g, x, { $param: 'initial_value' }, 'x[n−1]')
      const x2 = delay(g, x1, { $param: 'initial_value' }, 'x[n−2]')
      const y1 = delayOut(g, { $param: 'initial_value' }, 'y[n−1]')
      const y2 = delay(g, y1, { $param: 'initial_value' }, 'y[n−2]')

      const t0 = mul(g, invA0, x, 'b0·x')
      const t1 = mul(g, b1, x1, 'b1·x[n−1]')
      const t2 = mul(g, invA0, x2, 'b2·x[n−2]')
      const t3 = mul(g, b1, y1, 'a1·y[n−1]')
      const t4 = mul(g, a2, y2, 'a2·y[n−2]')
      const y = sum(g, [[t0], [t1], [t2], [t3, -1], [t4, -1]], 'y[n]')
      g.link(y, y1.id, 'u')

      const out = g.output('out', 'out')
      g.link(y, out.id, 'u')
    },
    FILTER_LIBRARY,
  )
}

/** 单个 Goertzel 频点核心；各频点共享窗口 ready 时复用同一组复位条件。 */
function addGoertzelCore(
  g: Graph,
  sample: Sig,
  targetFreq: Sig,
  magScale: Sig,
  ready: Sig,
  dt: Sig,
  label: string,
  includePhase: boolean,
): { magnitude: Sig; phase?: Sig } {
  const w = mul(g, gain(g, targetFreq, TWO_PI, `${label} 2π·f`), dt, `${label} ω`)
  const trig = sinCos(g, w, `${label} sin/cos`)
  const coeff = gain(g, trig.cos, 2, `${label} 2cos`)
  const s1 = delayOut(g, 0, `${label} s[n−1]`)
  const s2 = delayOut(g, 0, `${label} s[n−2]`)
  const s0 = sum(
    g,
    [[sample], [mul(g, coeff, s1, `${label} coeff·s[n−1]`)], [s2, -1]],
    `${label} s[n]`,
  )
  const real = sum(g, [[mul(g, s0, trig.cos, `${label} s·cos`)], [s1, -1]], `${label} real`)
  const imag = mul(g, s0, trig.sin, `${label} imag`)
  const magSq = sum(
    g,
    [[mul(g, real, real, `${label} real²`)], [mul(g, imag, imag, `${label} imag²`)]],
    `${label} |X|²`,
  )
  const magnitudeRaw = mul(g, sqrt(g, magSq, `${label} |X|`), magScale, `${label} magnitude`)
  const magnitude = sampleHold(g, magnitudeRaw, ready, 0, `${label} magnitude 保持`)

  const zero = g.constant(0, `${label} 0`)
  const s1Next = select(g, ready, zero, s0, `${label} s1 复位`)
  const s2Next = select(g, ready, zero, s1, `${label} s2 复位`)
  g.link(s1Next, s1.id, 'u')
  g.link(s2Next, s2.id, 'u')

  if (!includePhase) {
    return { magnitude }
  }
  const phaseRaw = atan2(g, imag, real, `${label} phase`)
  const phase = sampleHold(g, phaseRaw, ready, 0, `${label} phase 保持`)
  return { magnitude, phase }
}

function goertzelAnalyser(): ComponentDefinition {
  return component(
    'builtin.diansai-goertzel',
    'Goertzel 单频 DFT',
    '与模板 dsp/goertzel 一致：s[n] = x[n] + 2cos(ω)s[n−1] − s[n−2]，每 window_size 点输出一次幅值、相位与单拍 ready 脉冲；采样频率取工程 tickRate。',
    [
      numberParam('target_freq', '目标频率', 50, 'Hz', 1, 0.01),
      numberParam('window_size', '窗口点数', 1000, undefined, 1, 0),
    ],
    [{ id: 'sample', label: '采样值' }],
    [
      { id: 'magnitude', label: 'magnitude' },
      { id: 'phase', label: 'phase', unit: 'rad' },
      { id: 'ready', label: 'ready', kind: 'bool' },
    ],
    (g) => {
      const sample = g.input('sample', '采样值')
      const targetFreq = g.param('target_freq', '目标频率')
      const windowSize = g.param('window_size', '窗口点数')
      const dt = g.clock().dt
      const zero = g.constant(0, '常数 0')
      const one = g.constant(1, '常数 1')
      const two = g.constant(2, '常数 2')

      const countPrev = delayOut(g, 0, 'count[n−1]')
      const countRaw = sum(g, [[countPrev], [one]], 'count+1')
      const ready = compare(g, countRaw, windowSize, 'ge', 'count>=N')
      const countNext = select(g, ready, zero, countRaw, 'count 复位')
      g.link(countNext, countPrev.id, 'u')

      const scaleRaw = div(g, two, windowSize, '2/N')
      const magScale = select(
        g,
        compare(g, windowSize, zero, 'gt', 'N>0'),
        scaleRaw,
        zero,
        'magScale',
      )
      const core = addGoertzelCore(g, sample, targetFreq, magScale, ready, dt, 'Goertzel', true)
      const outMagnitude = g.output('magnitude', 'magnitude')
      const outPhase = g.output('phase', 'phase')
      const outReady = g.output('ready', 'ready')
      g.link(core.magnitude, outMagnitude.id, 'u')
      g.link(core.phase as Sig, outPhase.id, 'u')
      g.link(ready, outReady.id, 'u')
    },
    MEASURE_LIBRARY,
  )
}

function thdAnalyser(): ComponentDefinition {
  return component(
    'builtin.diansai-thd',
    'THD 总谐波畸变率',
    '与模板 measure/ac/thd 一致：窗口取一个基波周期 N=fs/f0，1~max_order 次 Goertzel 计算基波幅值与 THD=√ΣVh²/V1；data_ready 每基波周期输出一个 tick 脉冲。',
    [
      numberParam('fundamental_freq', '基波频率', 50, 'Hz', 1, 0.01),
      numberParam('max_order', '最高分析次数（≤15）', 15, undefined, 1, 1, 15),
    ],
    [{ id: 'sample', label: '采样值' }],
    [
      { id: 'fundamental', label: 'fundamental' },
      { id: 'thd', label: 'thd' },
      { id: 'data_ready', label: 'data_ready', kind: 'trigger' },
    ],
    (g) => {
      const sample = g.input('sample', '采样值')
      const f0 = g.param('fundamental_freq', '基波频率')
      const maxOrder = g.param('max_order', '最高分析次数')
      const dt = g.clock().dt
      const zero = g.constant(0, '常数 0')
      const one = g.constant(1, '常数 1')
      const two = g.constant(2, '常数 2')
      const epsilon = g.constant(1e-6, '取整容差')
      const floorId = g.add('round', '窗口点数 floor(fs/f0)', { mode: 'trunc' })
      const ratio = sum(g, [[div(g, one, mul(g, f0, dt, 'f0·dt'), 'fs/f0')], [epsilon]], 'fs/f0+ε')
      g.link(ratio, floorId, 'u')
      const windowSize: Sig = { id: floorId, port: 'y' }

      const countPrev = delayOut(g, 0, 'count[n−1]')
      const countRaw = sum(g, [[countPrev], [one]], 'count+1')
      const ready = compare(g, countRaw, windowSize, 'ge', 'window 完成')
      const countNext = select(g, ready, zero, countRaw, 'count 复位')
      g.link(countNext, countPrev.id, 'u')

      const scaleRaw = div(g, two, windowSize, '2/N')
      const magScale = select(
        g,
        compare(g, windowSize, zero, 'gt', 'N>0'),
        scaleRaw,
        zero,
        'magScale',
      )

      const magnitudes: Sig[] = []
      for (let h = 1; h <= 15; h += 1) {
        const target = gain(g, f0, h, `${h} 次频率`)
        const core = addGoertzelCore(g, sample, target, magScale, ready, dt, `${h} 次`, false)
        magnitudes.push(core.magnitude)
      }
      const fundamental = magnitudes[0]
      const harmonicTerms: Array<[Sig]> = []
      for (let h = 2; h <= 15; h += 1) {
        const magnitude = magnitudes[h - 1]
        const square = mul(g, magnitude, magnitude, `${h} 次平方`)
        const gate = compare(g, maxOrder, g.constant(h, `${h} 次门限`), 'ge', `max_order>=${h}`)
        harmonicTerms.push([select(g, gate, square, zero, `${h} 次门控`)])
      }
      const sumSquare = sum(g, harmonicTerms, '谐波平方和')
      const harmonicRms = sqrt(g, sumSquare, '谐波有效值')
      const validFundamental = compare(
        g,
        fundamental,
        g.constant(1e-9, '基波门限'),
        'gt',
        '基波有效',
      )
      const thd = select(
        g,
        validFundamental,
        div(g, harmonicRms, fundamental, 'THD 比值'),
        zero,
        'THD',
      )
      const maxOrderValid = compare(g, maxOrder, zero, 'gt', 'max_order>0')
      const readyGate = and(g, ready, maxOrderValid, '有效窗口')
      const dataReady = pulse(g, readyGate, 'rising', 'data_ready 脉冲器')

      const outFundamental = g.output('fundamental', 'fundamental')
      const outThd = g.output('thd', 'thd')
      const outReady = g.output('data_ready', 'data_ready')
      g.link(fundamental, outFundamental.id, 'u')
      g.link(thd, outThd.id, 'u')
      g.link(dataReady, outReady.id, 'u')
    },
    MEASURE_LIBRARY,
  )
}

function protectController(): ComponentDefinition {
  return component(
    'builtin.diansai-protect',
    '阈值保护',
    '与模板 control/common/protect 一致：过压/过流与欠压带回差比较、连续越限 trip_count 拍去抖与锁存跳闸；trip_count=0 按 1 处理。',
    [
      numberParam('over_threshold', '上阈值（过压/过流）', 1, undefined, 0.1),
      numberParam('under_threshold', '下阈值（欠压）', 0, undefined, 0.1),
      numberParam('hysteresis', '回差', 0.1, undefined, 0.01, 0),
      numberParam('trip_count', '连续越限拍数（0 按 1 处理）', 1, undefined, 1, 0),
    ],
    [{ id: 'value', label: '监测值' }],
    [
      { id: 'over', label: 'over', kind: 'bool' },
      { id: 'under', label: 'under', kind: 'bool' },
      { id: 'tripped', label: 'tripped', kind: 'bool' },
    ],
    (g) => {
      const value = g.input('value', '监测值')
      const overThreshold = g.param('over_threshold', '上阈值')
      const underThreshold = g.param('under_threshold', '下阈值')
      const hysteresis = g.param('hysteresis', '回差')
      const tripCount = g.param('trip_count', '连续越限拍数')
      const zero = g.constant(0, '常数 0')
      const one = g.constant(1, '常数 1')
      const tripCountSafe = select(
        g,
        compare(g, tripCount, zero, 'gt', 'trip_count>0'),
        tripCount,
        one,
        'trip_count 有效值',
      )

      const overPrev = delayOut(g, 0, 'over[n−1]')
      const underPrev = delayOut(g, 0, 'under[n−1]')
      const overSet = compare(g, value, overThreshold, 'gt', 'value>over')
      const overClear = compare(
        g,
        value,
        sum(g, [[overThreshold], [hysteresis, -1]], 'over−回差'),
        'lt',
        'value<over−回差',
      )
      const overNext = select(
        g,
        overSet,
        one,
        select(g, overClear, zero, overPrev, 'over 保持'),
        'over',
      )
      const underSet = compare(g, value, underThreshold, 'lt', 'value<under')
      const underClear = compare(
        g,
        value,
        sum(g, [[underThreshold], [hysteresis]], 'under+回差'),
        'gt',
        'value>under+回差',
      )
      const underNext = select(
        g,
        underSet,
        one,
        select(g, underClear, zero, underPrev, 'under 保持'),
        'under',
      )
      g.link(overNext, overPrev.id, 'u')
      g.link(underNext, underPrev.id, 'u')

      const overCountPrev = delayOut(g, 0, 'over_count[n−1]')
      const underCountPrev = delayOut(g, 0, 'under_count[n−1]')
      const overCountNext = select(
        g,
        overNext,
        minOf(
          g,
          sum(g, [[overCountPrev], [one]], 'over_count+1'),
          tripCountSafe,
          'over_count 上限',
        ),
        zero,
        'over_count',
      )
      const underCountNext = select(
        g,
        underNext,
        minOf(
          g,
          sum(g, [[underCountPrev], [one]], 'under_count+1'),
          tripCountSafe,
          'under_count 上限',
        ),
        zero,
        'under_count',
      )
      g.link(overCountNext, overCountPrev.id, 'u')
      g.link(underCountNext, underCountPrev.id, 'u')

      const trippedPrev = delayOut(g, 0, 'tripped[n−1]')
      const overTrip = compare(g, overCountNext, tripCountSafe, 'ge', 'over_count>=trip_count')
      const underTrip = compare(g, underCountNext, tripCountSafe, 'ge', 'under_count>=trip_count')
      const trippedNext = select(
        g,
        orLogic(g, overTrip, underTrip, '越限跳闸'),
        one,
        trippedPrev,
        'tripped 锁存',
      )
      g.link(trippedNext, trippedPrev.id, 'u')

      const outOver = g.output('over', 'over')
      const outUnder = g.output('under', 'under')
      const outTripped = g.output('tripped', 'tripped')
      g.link(overNext, outOver.id, 'u')
      g.link(underNext, outUnder.id, 'u')
      g.link(trippedNext, outTripped.id, 'u')
    },
    CONTROL_LIBRARY,
  )
}

function cvCcController(): ComponentDefinition {
  return component(
    'builtin.diansai-cv-cc',
    'CV/CC 双环控制器',
    '与模板 control/dc/cv_cc 一致：电压环与电流环两个增量式 PI 同时运行，电流超过 i_target 切恒流、低于 i_target−switch_margin 切回恒压；闲置环跟踪当前占空比实现无扰切换。',
    [
      numberParam('kp_v', '电压环 Kp', 1, undefined, 0.01),
      numberParam('ki_v', '电压环 Ki', 50, undefined, 0.1),
      numberParam('kp_i', '电流环 Kp', 1, undefined, 0.01),
      numberParam('ki_i', '电流环 Ki', 50, undefined, 0.1),
      numberParam('switch_margin', '模式切换回差', 0.1, 'A', 0.01, 0),
      numberParam('out_min', '占空比下限', 0, undefined, 0.01),
      numberParam('out_max', '占空比上限', 1, undefined, 0.01),
      numberParam('initial_output', '初始占空比', 0, undefined, 0.01),
    ],
    [
      { id: 'v_out', label: '实测输出电压', unit: 'V' },
      { id: 'i_out', label: '实测输出电流', unit: 'A' },
      { id: 'v_target', label: '恒压目标', unit: 'V' },
      { id: 'i_target', label: '恒流目标', unit: 'A' },
    ],
    [{ id: 'out', label: 'out' }],
    (g) => {
      const vOut = g.input('v_out', '实测输出电压')
      const iOut = g.input('i_out', '实测输出电流')
      const vTarget = g.input('v_target', '恒压目标')
      const iTarget = g.input('i_target', '恒流目标')
      const kpV = g.param('kp_v', '电压环 Kp')
      const kiV = g.param('ki_v', '电压环 Ki')
      const kpI = g.param('kp_i', '电流环 Kp')
      const kiI = g.param('ki_i', '电流环 Ki')
      const switchMargin = g.param('switch_margin', '回差')
      const zero = g.constant(0, '常数 0')
      const one = g.constant(1, '常数 1')

      const errorV = sum(g, [[vTarget], [vOut, -1]], '电压误差 e_v')
      const prevErrorV = delay(g, errorV, 0, 'e_v[n−1]')
      const deltaV = sum(
        g,
        [
          [mul(g, kpV, sum(g, [[errorV], [prevErrorV, -1]], 'Δe_v'), 'Kp_v·Δe_v')],
          [mul(g, kiV, errorV, 'Ki_v·e_v')],
        ],
        'Δu_v',
      )
      const errorI = sum(g, [[iTarget], [iOut, -1]], '电流误差 e_i')
      const prevErrorI = delay(g, errorI, 0, 'e_i[n−1]')
      const deltaI = sum(
        g,
        [
          [mul(g, kpI, sum(g, [[errorI], [prevErrorI, -1]], 'Δe_i'), 'Kp_i·Δe_i')],
          [mul(g, kiI, errorI, 'Ki_i·e_i')],
        ],
        'Δu_i',
      )

      // 两个 PI 环在每拍结束时都等于当前生效占空比（闲置环通过 Set_Output 跟踪），
      // 因此可共用一个输出状态回代，保持与模板无扰切换一致。
      const dutyPrev = delayOut(g, { $param: 'initial_output' }, 'duty[n−1]')
      const dutyV = saturation(
        g,
        sum(g, [[dutyPrev], [deltaV]], '电压环输出'),
        { $param: 'out_min' },
        { $param: 'out_max' },
        '电压环限幅',
      )
      const dutyI = saturation(
        g,
        sum(g, [[dutyPrev], [deltaI]], '电流环输出'),
        { $param: 'out_min' },
        { $param: 'out_max' },
        '电流环限幅',
      )

      const modePrev = delayOut(g, 0, 'mode[n−1]')
      const modeIsCC = compare(g, modePrev, zero, 'ne', '当前 CC 模式')
      const toCC = compare(g, iOut, iTarget, 'gt', 'i_out>i_target')
      const backCV = compare(
        g,
        iOut,
        sum(g, [[iTarget], [switchMargin, -1]], 'i_target−回差'),
        'lt',
        'i_out<i_target−回差',
      )
      const modeNext = select(
        g,
        modeIsCC,
        select(g, backCV, zero, one, 'CC 保持'),
        select(g, toCC, one, zero, 'CV 保持'),
        'mode',
      )
      g.link(modeNext, modePrev.id, 'u')

      const nextIsCC = compare(g, modeNext, zero, 'ne', '切换后 CC')
      const duty = select(g, nextIsCC, dutyI, dutyV, '生效占空比')
      g.link(duty, dutyPrev.id, 'u')

      const out = g.output('out', 'out')
      g.link(duty, out.id, 'u')
    },
    CONTROL_LIBRARY,
  )
}

function droopController(): ComponentDefinition {
  return component(
    'builtin.diansai-droop',
    '下垂控制',
    '与模板 control/ac/droop 一致：f = f0 − m·P_filt，V = V0 − n·Q_filt；P/Q 先经一阶低通（不可省略）再按下垂线量程限幅；采样频率取工程 tickRate。',
    [
      numberParam('freq_noload', '空载频率 f0', 50, 'Hz', 0.1),
      numberParam('amp_noload', '空载电压幅值 V0', 1, 'V', 0.01),
      numberParam('m', '有功-频率下垂系数 m', 0, 'Hz/W', 0.001, 0),
      numberParam('n', '无功-电压下垂系数 n', 0, 'V/var', 0.001, 0),
      numberParam('filter_cutoff', 'P/Q 低通截止频率', 10, 'Hz', 1, 0.01),
    ],
    [
      { id: 'p', label: '有功功率', unit: 'W' },
      { id: 'q', label: '无功功率', unit: 'var' },
    ],
    [
      { id: 'freq', label: 'freq', unit: 'Hz' },
      { id: 'amplitude', label: 'amplitude', unit: 'V' },
    ],
    (g) => {
      const p = g.input('p', '有功功率')
      const q = g.input('q', '无功功率')
      const freqNoload = g.param('freq_noload', '空载频率')
      const ampNoload = g.param('amp_noload', '空载幅值')
      const m = g.param('m', 'm')
      const n = g.param('n', 'n')
      const cutoff = g.param('filter_cutoff', '低通截止频率')
      const zero = g.constant(0, '常数 0')
      const dt = g.clock().dt
      const omegaDt = mul(g, gain(g, cutoff, TWO_PI, '2π·cutoff'), dt, '2π·cutoff·dt')
      const exponent = gain(g, omegaDt, -1, '−2π·cutoff·dt')
      const expId = g.add('exp', 'e^(−2π·fc·dt)')
      g.link(exponent, expId, 'u')
      const decay: Sig = { id: expId, port: 'y' }
      const alpha = sum(g, [[g.constant(1, '常数 1')], [decay, -1]], 'α=1−e^…')

      const pPrev = delayOut(g, 0, 'p_filt[n−1]')
      const pNext = sum(
        g,
        [[pPrev], [mul(g, alpha, sum(g, [[p], [pPrev, -1]], 'p−p_filt[n−1]'), 'α·差')]],
        'p_filt[n]',
      )
      g.link(pNext, pPrev.id, 'u')
      const qPrev = delayOut(g, 0, 'q_filt[n−1]')
      const qNext = sum(
        g,
        [[qPrev], [mul(g, alpha, sum(g, [[q], [qPrev, -1]], 'q−q_filt[n−1]'), 'α·差')]],
        'q_filt[n]',
      )
      g.link(qNext, qPrev.id, 'u')

      const pMax = select(
        g,
        compare(g, m, zero, 'gt', 'm>0'),
        div(g, freqNoload, m, 'f0/m'),
        zero,
        'p_max',
      )
      const qMax = select(
        g,
        compare(g, n, zero, 'gt', 'n>0'),
        div(g, ampNoload, n, 'V0/n'),
        zero,
        'q_max',
      )
      const pFilt = clampSignal(g, pNext, gain(g, pMax, -1, '−p_max'), pMax, 'p 限幅')
      const qFilt = clampSignal(g, qNext, gain(g, qMax, -1, '−q_max'), qMax, 'q 限幅')

      const freq = sum(g, [[freqNoload], [mul(g, m, pFilt, 'm·p_filt'), -1]], 'freq = f0 − m·p')
      const amplitude = sum(
        g,
        [[ampNoload], [mul(g, n, qFilt, 'n·q_filt'), -1]],
        'amplitude = V0 − n·q',
      )
      const outFreq = g.output('freq', 'freq')
      const outAmplitude = g.output('amplitude', 'amplitude')
      g.link(freq, outFreq.id, 'u')
      g.link(amplitude, outAmplitude.id, 'u')
    },
    CONTROL_LIBRARY,
  )
}

function powerParams(L: number, C: number, R: number): ComponentParam[] {
  return [
    numberParam('L', '电感 L', L, 'H', 0.000001),
    numberParam('C', '电容 C', C, 'F', 0.000001),
    numberParam('dead_time', '死区 Td', 0.5, 'µs', 0.1),
    numberParam('fsw', '开关频率 fsw', 20000, 'Hz', 1000),
    numberParam('R', '负载电阻 R', R, 'Ω', 0.1),
    {
      id: 'no_load',
      label: '空载（忽略 R）',
      kind: 'boolean',
      defaultValue: false,
      help: '空载时负载电流固定为 0；否则按 v_out / R 计算',
    },
    numberParam('iL0', '电感电流初值', 0, 'A', 0.01),
    numberParam('vout0', '输出电压初值', 0, 'V', 0.01),
  ]
}

const POWER_INPUTS: ComponentDefinition['inputs'] = [
  { id: 'd', label: '占空比 d' },
  { id: 'vin', label: '输入电压 Vin', unit: 'V' },
]

function powerOutputPorts(includeBridge = false): ComponentDefinition['outputs'] {
  return [
    { id: 'v_out', label: '输出电压', unit: 'V' },
    { id: 'i_L', label: '电感电流', unit: 'A' },
    { id: 'i_C', label: '电容电流', unit: 'A' },
    { id: 'i_load', label: '负载电流', unit: 'A' },
    { id: 'i_in', label: '输入电流', unit: 'A' },
    ...(includeBridge ? [{ id: 'v_bridge', label: '桥臂电压', unit: 'V' }] : []),
  ]
}

interface PowerStageValues {
  vOut: Sig
  iL: Sig
  iC: Sig
  iLoad: Sig
  iIn: Sig
  vBridge?: Sig
}

function linkPowerOutputs(g: Graph, values: PowerStageValues, includeBridge = false): void {
  const vOut = g.output('v_out', '输出电压')
  const iL = g.output('i_L', '电感电流')
  const iC = g.output('i_C', '电容电流')
  const iLoad = g.output('i_load', '负载电流')
  const iIn = g.output('i_in', '输入电流')
  g.link(values.vOut, vOut.id, 'u')
  g.link(values.iL, iL.id, 'u')
  g.link(values.iC, iC.id, 'u')
  g.link(values.iLoad, iLoad.id, 'u')
  g.link(values.iIn, iIn.id, 'u')
  if (includeBridge && values.vBridge) {
    const vBridge = g.output('v_bridge', '桥臂电压')
    g.link(values.vBridge, vBridge.id, 'u')
  }
}

function integratorState(g: Graph, initial: NumberBinding, name: string): Sig {
  const id = g.add('integrator', name, { initial })
  return { id, port: 'y' }
}

function signOf(g: Graph, u: Sig, name: string): Sig {
  const id = g.add('sign', name)
  g.link(u, id, 'u')
  return { id, port: 'y' }
}

/**
 * 平均死区模型：把 Td/Tsw 按电感电流方向折算成占空比损失。
 * 正电流时有效占空比减小，负电流时增大；结果限幅到 0..1。
 */
function loadCurrent(g: Graph, vOut: Sig, R: Sig, noLoad: Sig, label: string): Sig {
  const current = div(g, vOut, R, `${label} 负载电流`)
  const zero = g.constant(0, `${label} 空载电流 0`)
  return select(g, noLoad, zero, current, `${label} 负载电流选择`)
}

function deadTimeDuty(g: Graph, duty: Sig, iL: Sig, fsw: Sig, deadTime: Sig, label: string): Sig {
  const zero = g.constant(0, `${label} 常数 0`)
  const one = g.constant(1, `${label} 常数 1`)
  const micro = g.constant(0.000001, `${label} µs→s`)
  const seconds = mul(g, deadTime, micro, `${label} Td(s)`)
  const rawRatio = mul(g, seconds, fsw, `${label} Td/Tsw`)
  const direction = signOf(g, iL, `${label} 电流方向`)
  const loss = mul(g, rawRatio, direction, `${label} 死区占空比损失`)
  const limited = clampSignal(g, duty, zero, one, `${label} duty 限幅`)
  return clampSignal(
    g,
    sum(g, [[limited], [loss, -1]], `${label} d_eff 修正`),
    zero,
    one,
    `${label} d_eff`,
  )
}

/** 两管同步 Buck 平均模型。 */
function halfBridgeBuckStage(): ComponentDefinition {
  return component(
    'builtin.diansai-half-bridge-buck',
    '半桥 Buck 开关电路',
    '两管同步 Buck 平均开关模型：d_eff·Vin 经 LC 滤波输出；死区 Td 按电感电流方向折算为占空比损失。输出 v_out、i_L、i_C、i_load、i_in。',
    powerParams(0.0001, 0.00047, 10),
    POWER_INPUTS,
    powerOutputPorts(),
    (g) => {
      const duty = g.input('d', '占空比 d')
      const vin = g.input('vin', '输入电压 Vin')
      const L = g.param('L', '电感 L')
      const C = g.param('C', '电容 C')
      const R = g.param('R', '负载电阻 R')
      const fsw = g.param('fsw', '开关频率 fsw')
      const deadTime = g.param('dead_time', '死区 Td')
      const noLoad = g.param('no_load', '空载')

      const iL = integratorState(g, { $param: 'iL0' }, '电感电流 i_L')
      const vOut = integratorState(g, { $param: 'vout0' }, '输出电压 v_out')
      const dEff = deadTimeDuty(g, duty, iL, fsw, deadTime, 'Buck')

      const vSwitch = mul(g, dEff, vin, 'Buck 开关节点平均电压')
      const vL = sum(g, [[vSwitch], [vOut, -1]], 'Buck 电感电压')
      g.link(div(g, vL, L, 'di_L/dt'), iL.id, 'u')

      const iLoad = loadCurrent(g, vOut, R, noLoad, 'Buck')
      const iC = sum(g, [[iL], [iLoad, -1]], 'Buck 电容电流')
      g.link(div(g, iC, C, 'dv_out/dt'), vOut.id, 'u')
      const iIn = mul(g, dEff, iL, 'Buck 输入电流')

      linkPowerOutputs(g, { vOut, iL, iC, iLoad, iIn })
    },
    POWER_LIBRARY,
  )
}

/** 两管同步 Boost 平均模型。 */
function halfBridgeBoostStage(): ComponentDefinition {
  return component(
    'builtin.diansai-half-bridge-boost',
    '半桥 Boost 开关电路',
    '两管同步 Boost 平均开关模型：Vin 经电感升压到输出；死区 Td 按电感电流方向折算为占空比损失。输出 v_out、i_L、i_C、i_load、i_in。',
    powerParams(0.00022, 0.00047, 50),
    POWER_INPUTS,
    powerOutputPorts(),
    (g) => {
      const duty = g.input('d', '占空比 d')
      const vin = g.input('vin', '输入电压 Vin')
      const L = g.param('L', '电感 L')
      const C = g.param('C', '电容 C')
      const R = g.param('R', '负载电阻 R')
      const fsw = g.param('fsw', '开关频率 fsw')
      const deadTime = g.param('dead_time', '死区 Td')
      const noLoad = g.param('no_load', '空载')
      const one = g.constant(1, 'Boost 常数 1')

      const iL = integratorState(g, { $param: 'iL0' }, '电感电流 i_L')
      const vOut = integratorState(g, { $param: 'vout0' }, '输出电压 v_out')
      const dEff = deadTimeDuty(g, duty, iL, fsw, deadTime, 'Boost')
      const oneMinusD = sum(g, [[one], [dEff, -1]], 'Boost 1−d_eff')

      const vOutSide = mul(g, oneMinusD, vOut, 'Boost 输出侧电压')
      const vL = sum(g, [[vin], [vOutSide, -1]], 'Boost 电感电压')
      g.link(div(g, vL, L, 'di_L/dt'), iL.id, 'u')

      const iCellOut = mul(g, oneMinusD, iL, 'Boost 输出侧电流')
      const iLoad = loadCurrent(g, vOut, R, noLoad, 'Boost')
      const iC = sum(g, [[iCellOut], [iLoad, -1]], 'Boost 电容电流')
      g.link(div(g, iC, C, 'dv_out/dt'), vOut.id, 'u')

      linkPowerOutputs(g, { vOut, iL, iC, iLoad, iIn: iL })
    },
    POWER_LIBRARY,
  )
}

/** 四管非反相 Buck-Boost 平均模型。 */
function fourSwitchBuckBoostStage(): ComponentDefinition {
  return component(
    'builtin.diansai-four-switch-buck-boost',
    '四管 Buck-Boost 开关电路',
    '四管非反相 Buck-Boost 平均开关模型：输入侧占空比 d_eff、输出侧 1−d_eff；死区 Td 按电感电流方向折算为占空比损失。输出 v_out、i_L、i_C、i_load、i_in。',
    powerParams(0.00022, 0.00047, 50),
    POWER_INPUTS,
    powerOutputPorts(),
    (g) => {
      const duty = g.input('d', '占空比 d')
      const vin = g.input('vin', '输入电压 Vin')
      const L = g.param('L', '电感 L')
      const C = g.param('C', '电容 C')
      const R = g.param('R', '负载电阻 R')
      const fsw = g.param('fsw', '开关频率 fsw')
      const deadTime = g.param('dead_time', '死区 Td')
      const noLoad = g.param('no_load', '空载')
      const one = g.constant(1, 'Buck-Boost 常数 1')

      const iL = integratorState(g, { $param: 'iL0' }, '电感电流 i_L')
      const vOut = integratorState(g, { $param: 'vout0' }, '输出电压 v_out')
      const dEff = deadTimeDuty(g, duty, iL, fsw, deadTime, 'Buck-Boost')
      const oneMinusD = sum(g, [[one], [dEff, -1]], 'Buck-Boost 1−d_eff')

      const vInSide = mul(g, dEff, vin, 'Buck-Boost 输入侧电压')
      const vOutSide = mul(g, oneMinusD, vOut, 'Buck-Boost 输出侧电压')
      const vL = sum(g, [[vInSide], [vOutSide, -1]], 'Buck-Boost 电感电压')
      g.link(div(g, vL, L, 'di_L/dt'), iL.id, 'u')

      const iCellOut = mul(g, oneMinusD, iL, 'Buck-Boost 输出侧电流')
      const iLoad = loadCurrent(g, vOut, R, noLoad, 'Buck-Boost')
      const iC = sum(g, [[iCellOut], [iLoad, -1]], 'Buck-Boost 电容电流')
      g.link(div(g, iC, C, 'dv_out/dt'), vOut.id, 'u')
      const iIn = mul(g, dEff, iL, 'Buck-Boost 输入电流')

      linkPowerOutputs(g, { vOut, iL, iC, iLoad, iIn })
    },
    POWER_LIBRARY,
  )
}

/** 全桥单相逆变平均模型。 */
function fullBridgeInverterStage(): ComponentDefinition {
  return component(
    'builtin.diansai-full-bridge-inverter',
    '全桥单相逆变开关电路',
    '四管全桥单相逆变平均开关模型：d=0.5 时输出为零，d−0.5 控制桥臂差分电压；输出电压经 LC 滤波。死区 Td 按电感电流方向折算为占空比损失。输出 v_out、i_L、i_C、i_load、i_in、v_bridge。',
    powerParams(0.002, 0.00001, 12),
    [
      { id: 'd', label: '桥臂占空比 d（0.5 为零输出）' },
      { id: 'vin', label: '输入电压 Vin', unit: 'V' },
    ],
    powerOutputPorts(true),
    (g) => {
      const duty = g.input('d', '桥臂占空比 d')
      const vin = g.input('vin', '输入电压 Vin')
      const L = g.param('L', '电感 L')
      const C = g.param('C', '电容 C')
      const R = g.param('R', '负载电阻 R')
      const fsw = g.param('fsw', '开关频率 fsw')
      const deadTime = g.param('dead_time', '死区 Td')
      const noLoad = g.param('no_load', '空载')
      const one = g.constant(1, '逆变常数 1')

      const iL = integratorState(g, { $param: 'iL0' }, '电感电流 i_L')
      const vOut = integratorState(g, { $param: 'vout0' }, '输出电压 v_out')
      const dEff = deadTimeDuty(g, duty, iL, fsw, deadTime, '全桥')
      const dDiff = sum(
        g,
        [
          [dEff, 2],
          [one, -1],
        ],
        '差分占空比 2d−1',
      )
      const vBridge = mul(g, dDiff, vin, '桥臂平均电压')

      const vL = sum(g, [[vBridge], [vOut, -1]], '逆变电感电压')
      g.link(div(g, vL, L, 'di_L/dt'), iL.id, 'u')

      const iLoad = loadCurrent(g, vOut, R, noLoad, '逆变')
      const iC = sum(g, [[iL], [iLoad, -1]], '逆变电容电流')
      g.link(div(g, iC, C, 'dv_out/dt'), vOut.id, 'u')
      const iIn = mul(g, dDiff, iL, '逆变输入电流')

      linkPowerOutputs(g, { vOut, iL, iC, iLoad, iIn, vBridge }, true)
    },
    POWER_LIBRARY,
  )
}

export const diansaiComponents: ComponentDefinition[] = [
  sogiComponent(),
  softStartComponent(),
  lpfFilter(),
  notchFilter(),
  slidingAverage(),
  kalmanFilter(),
  harmonicFilter(),
  goertzelAnalyser(),
  thdAnalyser(),
  spll(),
  sinAnalyzer(),
  powerMeter(),
  dcMeter(),
  mpptController(),
  spwmComponent(),
  pController(),
  piController(),
  pdController(),
  pidController(),
  resonantController('pr'),
  resonantController('qpr'),
  protectController(),
  cvCcController(),
  droopController(),
  halfBridgeBuckStage(),
  halfBridgeBoostStage(),
  fourSwitchBuckBoostStage(),
  fullBridgeInverterStage(),
].map((component) => {
  const result = normalizeInterfacePositions(component)
  for (const block of result.blocks) {
    migrateLegacyInputParams(block)
  }
  return result
})
