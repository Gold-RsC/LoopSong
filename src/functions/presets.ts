import type { FunctionDefinition } from './types'

const CLAMP_HELPER = `function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max)
}`

const PI_IMPLEMENTATION = `${CLAMP_HELPER}

function resetState(ctx) {
  const { initial_output, out_min, out_max } = ctx.params
  ctx.state.previousError = 0
  ctx.state.output = clamp(initial_output, out_min, out_max)
}

function init(ctx) {
  resetState(ctx)
  return { u: ctx.state.output }
}

function reset(ctx) {
  resetState(ctx)
  return { u: ctx.state.output }
}

function update(ctx) {
  const { kp, ki, out_min, out_max } = ctx.params
  const error = ctx.inputs.r - ctx.inputs.y
  const delta = kp * (error - ctx.state.previousError) + ki * error
  ctx.state.previousError = error
  ctx.state.output = clamp(ctx.state.output + delta, out_min, out_max)
  return { u: ctx.state.output }
}

module.exports = { init, reset, update }`

const QPR_IMPLEMENTATION = `${CLAMP_HELPER}

function syncCoefficients(ctx) {
  const key = [ctx.params.kp, ctx.params.kr, ctx.params.f0, ctx.params.wc, ctx.tickRate].join('|')
  if (ctx.state.coefficientKey === key) {
    return
  }
  const w0 = 2 * Math.PI * ctx.params.f0
  const wc = 2 * Math.PI * ctx.params.wc
  const k = 2 * ctx.tickRate
  const a0 = k * k + 2 * wc * k + w0 * w0
  const invA0 = 1 / a0
  const b0 = 2 * ctx.params.kr * wc * k * invA0
  ctx.state.b0 = b0
  ctx.state.b2 = -b0
  ctx.state.a1 = 2 * (w0 * w0 - k * k) * invA0
  ctx.state.a2 = (k * k - 2 * wc * k + w0 * w0) * invA0
  ctx.state.coefficientKey = key
}

function resetState(ctx) {
  ctx.state.e1 = 0
  ctx.state.e2 = 0
  ctx.state.r1 = 0
  ctx.state.r2 = 0
}

function init(ctx) {
  resetState(ctx)
  ctx.state.coefficientKey = ''
}

function reset(ctx) {
  resetState(ctx)
}

function update(ctx) {
  syncCoefficients(ctx)
  const { kp, out_min, out_max } = ctx.params
  const error = ctx.inputs.r - ctx.inputs.y
  const resonance =
    ctx.state.b0 * error +
    ctx.state.b2 * ctx.state.e2 -
    ctx.state.a1 * ctx.state.r1 -
    ctx.state.a2 * ctx.state.r2
  ctx.state.e2 = ctx.state.e1
  ctx.state.e1 = error
  ctx.state.r2 = ctx.state.r1
  ctx.state.r1 = resonance
  return { u: clamp(kp * error + resonance, out_min, out_max) }
}

module.exports = { init, reset, update }`

const SIN_ANALYZER_IMPLEMENTATION = `${CLAMP_HELPER}

const TWO_PI = 2 * Math.PI
const INV_SQRT2 = Math.SQRT1_2
const PLL_OMEGA_N = TWO_PI * 20
const PLL_ZETA = 0.707
const SETTLE_CYCLES = 2
const FREQ_CYCLES = 4
const MIN_MAG_SQ = 1e-9
const MIN_PLL_MAG = 1e-6

function resetState(ctx) {
  const { grid_freq, min_freq, max_freq } = ctx.params
  const gridFreq = clamp(grid_freq, min_freq, max_freq)
  const dt = 1 / ctx.tickRate
  const wn = gridFreq * TWO_PI
  const x = wn * dt
  const y = x * x
  const temp = 1 / (x + y + 4)
  const lpfKp = 2 * PLL_ZETA * PLL_OMEGA_N / TWO_PI
  const lpfKi = PLL_OMEGA_N * PLL_OMEGA_N / TWO_PI
  ctx.state = {
    gridFreq,
    dt,
    osgB0: x * temp,
    osgA1: 2 * (4 - y) * temp,
    osgA2: (x - y - 4) * temp,
    osgQB0: 0.5 * y * temp,
    osgQB1: y * temp,
    osgQB2: 0.5 * y * temp,
    u1: 0,
    u2: 0,
    osgU1: 0,
    osgU2: 0,
    osgQ1: 0,
    osgQ2: 0,
    lpfB0: lpfKp + lpfKi * dt,
    lpfB1: -lpfKp,
    lpfYlf1: 0,
    lpfErrPrev: 0,
    pllTheta: 0,
    sine: 0,
    cosine: 0,
    alphaPrev: 0,
    ampSqSum: 0,
    sqSum: 0,
    dcSum: 0,
    sampleCount: 0,
    freqSum: 0,
    freqCycles: 0,
    cycleCount: 0,
    freqValid: false,
    freqAvg: gridFreq,
    theta: 0,
    rms: 0,
    freq: 0,
    amplitude: 0,
    rmsTotal: 0,
    dcOffset: 0,
    locked: 0,
    dataReady: false,
  }
}

function init(ctx) {
  resetState(ctx)
}

function reset(ctx) {
  resetState(ctx)
}

function update(ctx) {
  const s = ctx.state
  const sample = ctx.inputs.u

  // SOGI 正交信号发生器
  const osgU0 = s.osgB0 * (sample - s.u2) + s.osgA1 * s.osgU1 + s.osgA2 * s.osgU2
  const osgQ0 =
    s.osgQB0 * sample +
    s.osgQB1 * s.u1 +
    s.osgQB2 * s.u2 +
    s.osgA1 * s.osgQ1 +
    s.osgA2 * s.osgQ2

  // Park 变换与归一化鉴相
  const uQ = s.cosine * osgU0 + s.sine * osgQ0
  const uD = s.cosine * osgQ0 - s.sine * osgU0
  const mag = Math.sqrt(uQ * uQ + uD * uD)
  const err = mag > MIN_PLL_MAG ? uQ / mag : 0

  // 环路滤波与 VCO
  const ylf = s.lpfYlf1 + s.lpfB0 * err + s.lpfB1 * s.lpfErrPrev
  s.lpfYlf1 = ylf
  s.lpfErrPrev = err
  const fo = s.gridFreq + ylf
  let pllTheta = s.pllTheta + fo * s.dt * TWO_PI
  if (pllTheta >= TWO_PI) {
    pllTheta -= TWO_PI
  }
  s.pllTheta = pllTheta
  s.sine = Math.sin(pllTheta)
  s.cosine = Math.cos(pllTheta + Math.PI / 2)

  // 数据移位
  s.u2 = s.u1
  s.u1 = sample
  s.osgU2 = s.osgU1
  s.osgU1 = osgU0
  s.osgQ2 = s.osgQ1
  s.osgQ1 = osgQ0

  // 基波相位
  const alpha = osgU0
  const beta = osgQ0
  const magSq = alpha * alpha + beta * beta
  if (magSq > MIN_MAG_SQ) {
    let measuredTheta = Math.atan2(alpha, -beta)
    if (measuredTheta < 0) {
      measuredTheta += TWO_PI
    }
    s.theta = measuredTheta
  }

  // 上升过零检测与周期统计
  const zeroCross = s.alphaPrev < 0 && alpha > 0
  s.alphaPrev = alpha
  if (zeroCross && s.sampleCount > 0) {
    const n = s.sampleCount
    const amplitude = Math.sqrt(s.ampSqSum / n)
    if (s.cycleCount < SETTLE_CYCLES) {
      s.cycleCount += 1
    } else {
      s.freqSum += n
      s.freqCycles += 1
      if (s.freqCycles >= FREQ_CYCLES) {
        s.freqAvg = ctx.tickRate * s.freqCycles / s.freqSum
        s.freqSum = 0
        s.freqCycles = 0
        s.freqValid = true
      }
      const valid =
        s.freqValid &&
        s.freqAvg >= ctx.params.min_freq &&
        s.freqAvg <= ctx.params.max_freq &&
        amplitude * INV_SQRT2 >= ctx.params.zcd_threshold
      s.locked = valid ? 1 : 0
      if (valid) {
        s.rms = amplitude * INV_SQRT2
        s.amplitude = amplitude
        s.freq = s.freqAvg
        s.rmsTotal = Math.sqrt(s.sqSum / n)
        s.dcOffset = s.dcSum / n
        s.dataReady = true
      }
    }
    s.ampSqSum = 0
    s.sqSum = 0
    s.dcSum = 0
    s.sampleCount = 0
  }

  s.ampSqSum += magSq
  s.sqSum += sample * sample
  s.dcSum += sample
  s.sampleCount += 1

  return {
    rms: s.rms,
    freq: s.freq,
    amplitude: s.amplitude,
    theta: s.theta,
    rms_total: s.rmsTotal,
    dc_offset: s.dcOffset,
    locked: s.locked,
  }
}

function dataReady(ctx) {
  if (ctx.state.dataReady) {
    ctx.state.dataReady = false
    return true
  }
  return false
}

module.exports = { init, reset, update, dataReady }`

const LIBRARY_ID = 'builtin'
const LIBRARY_NAME = '算法示例'

export const builtinFunctions: FunctionDefinition[] = [
  {
    id: 'builtin.fn.pi',
    name: 'PI 控制器',
    description:
      '与模板 control/common/pid 的 PI_Init / PI_Update 对齐：Δu = Kp·Δe + Ki·e，输出限幅。演示 Init / Reset / Update 与实例状态。',
    libraryId: LIBRARY_ID,
    libraryName: LIBRARY_NAME,
    inputs: [
      { id: 'r', label: 'r（目标）' },
      { id: 'y', label: 'y（反馈）' },
    ],
    outputs: [{ id: 'u', label: 'u', kind: 'number' }],
    params: [
      { id: 'kp', label: 'Kp', kind: 'number', defaultValue: 1, step: 0.01 },
      { id: 'ki', label: 'Ki', kind: 'number', defaultValue: 50, step: 0.1 },
      {
        id: 'out_min',
        label: '输出下限',
        kind: 'number',
        defaultValue: -10,
        step: 0.1,
      },
      {
        id: 'out_max',
        label: '输出上限',
        kind: 'number',
        defaultValue: 10,
        step: 0.1,
      },
      {
        id: 'initial_output',
        label: '初始输出',
        kind: 'number',
        defaultValue: 0,
        step: 0.1,
        help: '复位后的输出初值；运行中修改在下次复位时生效',
      },
    ],
    implementation: PI_IMPLEMENTATION,
    bindings: { init: 'init', reset: 'reset', update: 'update' },
  },
  {
    id: 'builtin.fn.qpr',
    name: 'QPR 控制器',
    description:
      '与模板 control/ac/qpr 对齐：G(s) = Kp + 2·Kr·wc·s / (s² + 2·wc·s + w0²)，Tustin 离散。参数变化时自动重算系数。',
    libraryId: LIBRARY_ID,
    libraryName: LIBRARY_NAME,
    inputs: [
      { id: 'r', label: 'r（目标）' },
      { id: 'y', label: 'y（反馈）' },
    ],
    outputs: [{ id: 'u', label: 'u', kind: 'number' }],
    params: [
      { id: 'kp', label: 'Kp', kind: 'number', defaultValue: 1, step: 0.01 },
      { id: 'kr', label: 'Kr', kind: 'number', defaultValue: 100, step: 1 },
      {
        id: 'f0',
        label: '谐振频率 f0',
        kind: 'number',
        defaultValue: 50,
        unit: 'Hz',
        min: 0,
        step: 1,
      },
      {
        id: 'wc',
        label: '带宽 wc',
        kind: 'number',
        defaultValue: 5,
        unit: 'Hz',
        min: 0,
        step: 0.1,
      },
      {
        id: 'out_min',
        label: '输出下限',
        kind: 'number',
        defaultValue: -10,
        step: 0.1,
      },
      {
        id: 'out_max',
        label: '输出上限',
        kind: 'number',
        defaultValue: 10,
        step: 0.1,
      },
    ],
    implementation: QPR_IMPLEMENTATION,
    bindings: { init: 'init', reset: 'reset', update: 'update' },
  },
  {
    id: 'builtin.fn.sin-analyzer',
    name: '正弦分析器',
    description:
      '与模板 measure/ac/sin_analyzer 对齐：SOGI-PLL 提取基波，按过零周期测量 RMS、频率、相位、真 RMS 与直流偏置；data_ready 由绑定的 dataReady 触发函数在 Update 后检查并清除，每基波周期输出一个 tick 的脉冲。',
    libraryId: LIBRARY_ID,
    libraryName: LIBRARY_NAME,
    inputs: [{ id: 'u', label: '采样值', unit: 'V' }],
    outputs: [
      { id: 'rms', label: 'rms', unit: 'V', kind: 'number' },
      { id: 'freq', label: 'freq', unit: 'Hz', kind: 'number' },
      { id: 'amplitude', label: 'amplitude', unit: 'V', kind: 'number' },
      { id: 'theta', label: 'theta', unit: 'rad', kind: 'number' },
      { id: 'rms_total', label: 'rms_total', unit: 'V', kind: 'number' },
      { id: 'dc_offset', label: 'dc_offset', unit: 'V', kind: 'number' },
      { id: 'data_ready', label: 'data_ready', kind: 'trigger' },
      { id: 'locked', label: 'locked', kind: 'bool' },
    ],
    params: [
      {
        id: 'grid_freq',
        label: 'SOGI 额定频率',
        kind: 'number',
        defaultValue: 50,
        unit: 'Hz',
        min: 0.1,
        step: 1,
        help: '复位时取该频率并限幅到最小 / 最大频率，用于 SOGI 系数',
      },
      {
        id: 'min_freq',
        label: '最小频率',
        kind: 'number',
        defaultValue: 45,
        unit: 'Hz',
        min: 0,
        step: 1,
      },
      {
        id: 'max_freq',
        label: '最大频率',
        kind: 'number',
        defaultValue: 55,
        unit: 'Hz',
        min: 0,
        step: 1,
      },
      {
        id: 'zcd_threshold',
        label: '最小基波有效值',
        kind: 'number',
        defaultValue: 0.01,
        min: 0,
        step: 0.001,
      },
    ],
    implementation: SIN_ANALYZER_IMPLEMENTATION,
    bindings: { init: 'init', reset: 'reset', update: 'update', trigger: 'dataReady' },
  },
]

export function isBuiltinFunctionId(id: string): boolean {
  return id.startsWith('builtin.')
}
