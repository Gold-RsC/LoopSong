import type { ComponentParam, FunctionModuleDefinition } from '../schema/project'
import { builtinFunctionModulesExtra } from './builtinModulesExtra'
import { builtinFunctionModulesTemplates } from './builtinModulesTemplates'

function numberParam(
  id: string,
  label: string,
  defaultValue: number,
  extra: Partial<Pick<ComponentParam, 'unit' | 'step' | 'min' | 'max' | 'help'>> = {},
): ComponentParam {
  return { id, label, kind: 'number', defaultValue, ...extra }
}

const SLIDING_SOURCE = `function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max)
}

function init(outMin, outMax, initialValue) {
  this.outMin = outMin
  this.outMax = outMax
  this.initialValue = initialValue
  this.window = [initialValue, initialValue, initialValue, initialValue, initialValue]
  this.sum = initialValue * 5
  this.index = 0
  this.out = initialValue
}

function update(x) {
  this.sum += x - this.window[this.index]
  this.window[this.index] = x
  this.index = (this.index + 1) % 5
  this.out = clamp(this.sum / 5, this.outMin, this.outMax)
  return this.out
}

function reset(initialValue) {
  this.initialValue = initialValue
  this.window = [initialValue, initialValue, initialValue, initialValue, initialValue]
  this.sum = initialValue * 5
  this.index = 0
  this.out = initialValue
  return this.out
}

function get() {
  return { out: this.out }
}

module.exports = { init, update, reset, get }`

const PID_SOURCE = `function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max)
}

function init(kp, ki, kd, outMin, outMax, initialOutput) {
  this.kp = kp
  this.ki = ki
  this.kd = kd
  this.outMin = outMin
  this.outMax = outMax
  this.previousError = 0
  this.previousPreviousError = 0
  this.count = 0
  this.output = clamp(initialOutput, outMin, outMax)
}

function update(now, target) {
  const error = target - now
  let delta = this.kp * (error - this.previousError) + this.ki * error
  if (this.kd !== 0 && this.count >= 2) {
    delta += this.kd * (error - 2 * this.previousError + this.previousPreviousError)
  }
  this.previousPreviousError = this.previousError
  this.previousError = error
  if (this.count < 2) {
    this.count += 1
  }
  this.output = clamp(this.output + delta, this.outMin, this.outMax)
  return this.output
}

function reset(initialOutput) {
  this.previousError = 0
  this.previousPreviousError = 0
  this.count = 0
  this.output = clamp(initialOutput, this.outMin, this.outMax)
}

function get() {
  return { out: this.output, previousError: this.previousError }
}

module.exports = { init, update, reset, get }`

const QPR_SOURCE = `function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max)
}

function init(kp, kr, f0, wc, outMin, outMax, initialOutput) {
  this.kp = kp
  this.kr = kr
  this.f0 = f0
  this.wc = wc
  this.outMin = outMin
  this.outMax = outMax
  this.e1 = 0
  this.e2 = 0
  this.r1 = 0
  this.r2 = 0
  this.output = initialOutput
  syncCoefficients.call(this)
}

function syncCoefficients() {
  const tickRate = this.tickRate || 20000
  const twoPi = 2 * 3.1415926
  const k = 2 * tickRate
  const w0 = twoPi * this.f0
  const wc = twoPi * this.wc
  const a0 = k * k + 2 * wc * k + w0 * w0
  const inv = 1 / a0
  this.b0 = (2 * this.kr * wc * k) * inv
  this.b2 = -this.b0
  this.a1 = 2 * (w0 * w0 - k * k) * inv
  this.a2 = (k * k - 2 * wc * k + w0 * w0) * inv
}

function update(now, target) {
  const error = target - now
  const resonance =
    this.b0 * error + this.b2 * this.e2 - this.a1 * this.r1 - this.a2 * this.r2
  this.e2 = this.e1
  this.e1 = error
  this.r2 = this.r1
  this.r1 = resonance
  this.output = clamp(this.kp * error + resonance, this.outMin, this.outMax)
  return this.output
}

function reset(initialOutput) {
  this.e1 = 0
  this.e2 = 0
  this.r1 = 0
  this.r2 = 0
  this.output = initialOutput
}

function get() {
  return { out: this.output, error: this.e1, resonance: this.r1 }
}

module.exports = { init, update, reset, get }`

const SOGI_SOURCE = `function init() {
  this.u1 = 0
  this.u2 = 0
  this.alpha1 = 0
  this.alpha2 = 0
  this.beta1 = 0
  this.beta2 = 0
}

function update(sample, gridFreq) {
  const dt = 1 / (this.tickRate || 20000)
  const twoPi = 2 * 3.1415926
  const x = gridFreq * twoPi * dt
  const y = x * x
  const temp = 1 / (x + y + 4)
  const b0 = x * temp
  const a1 = 2 * (4 - y) * temp
  const a2 = (x - y - 4) * temp
  const qb0 = 0.5 * y * temp
  const qb1 = qb0 * 2
  const alpha = b0 * (sample - this.u2) + a1 * this.alpha1 + a2 * this.alpha2
  const beta = qb0 * sample + qb1 * this.u1 + qb0 * this.u2 + a1 * this.beta1 + a2 * this.beta2
  this.u2 = this.u1
  this.u1 = sample
  this.alpha2 = this.alpha1
  this.alpha1 = alpha
  this.beta2 = this.beta1
  this.beta1 = beta
  return { alpha, beta }
}

function reset() {
  init.call(this)
}

function get() {
  return { alpha: this.alpha1, beta: this.beta1 }
}

module.exports = { init, update, reset, get }`

const SIN_ANALYZER_SOURCE = `function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max)
}

const MATH_PI = 3.1415926
const TWO_PI = 2 * MATH_PI
const INV_SQRT2 = 0.70710678
const SETTLE_CYCLES = 2
const FREQ_CYCLES = 4
const MIN_MAG_SQ = 1e-9

function fastAtan2(y, x) {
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
    r = 0.5 * MATH_PI - r
  }
  if (x < 0) {
    r = MATH_PI - r
  }
  if (y < 0) {
    r = -r
  }
  return r
}

function init(gridFreq, minFreq, maxFreq, zcdThreshold) {
  this.minFreq = minFreq
  this.maxFreq = maxFreq
  this.zcdThreshold = zcdThreshold
  this.gridFreq = clamp(gridFreq, minFreq, maxFreq)
  const dt = 1 / (this.tickRate || 20000)
  const wn = this.gridFreq * TWO_PI
  const x = wn * dt
  const y = x * x
  const temp = 1 / (x + y + 4)
  this.osgB0 = x * temp
  this.osgA1 = 2 * (4 - y) * temp
  this.osgA2 = (x - y - 4) * temp
  this.osgQB0 = 0.5 * y * temp
  this.osgQB1 = this.osgQB0 * 2
  this.reset()
}

function reset() {
  this.u1 = 0
  this.u2 = 0
  this.osgU1 = 0
  this.osgU2 = 0
  this.osgQ1 = 0
  this.osgQ2 = 0
  this.alphaPrev = 0
  this.ampSqSum = 0
  this.sqSum = 0
  this.dcSum = 0
  this.sampleCount = 0
  this.freqSum = 0
  this.freqCycles = 0
  this.cycleCount = 0
  this.freqValid = false
  this.freqAvg = this.gridFreq
  this.theta = 0
  this.rms = 0
  this.freq = 0
  this.amplitude = 0
  this.rmsTotal = 0
  this.dcOffset = 0
  this.locked = 0
  this.dataReadyFlag = 0
}

function update(sample) {
  const osgU0 =
    this.osgB0 * (sample - this.u2) + this.osgA1 * this.osgU1 + this.osgA2 * this.osgU2
  const osgQ0 =
    this.osgQB0 * sample +
    this.osgQB1 * this.u1 +
    this.osgQB0 * this.u2 +
    this.osgA1 * this.osgQ1 +
    this.osgA2 * this.osgQ2
  this.u2 = this.u1
  this.u1 = sample
  this.osgU2 = this.osgU1
  this.osgU1 = osgU0
  this.osgQ2 = this.osgQ1
  this.osgQ1 = osgQ0

  const alpha = osgU0
  const beta = osgQ0
  const magSq = alpha * alpha + beta * beta
  if (magSq > MIN_MAG_SQ) {
    let theta = fastAtan2(alpha, -beta)
    if (theta < 0) {
      theta += TWO_PI
    }
    this.theta = theta
  }

  const zc = this.alphaPrev < 0 && alpha > 0
  this.alphaPrev = alpha
  if (zc && this.sampleCount > 0) {
    const n = this.sampleCount
    const amplitude = Math.sqrt(this.ampSqSum / n)
    if (this.cycleCount < SETTLE_CYCLES) {
      this.cycleCount += 1
    } else {
      this.freqSum += n
      this.freqCycles += 1
      if (this.freqCycles >= FREQ_CYCLES) {
        this.freqAvg = (this.tickRate || 20000) * this.freqCycles / this.freqSum
        this.freqSum = 0
        this.freqCycles = 0
        this.freqValid = true
      }
      const valid =
        this.freqValid &&
        this.freqAvg >= this.minFreq &&
        this.freqAvg <= this.maxFreq &&
        amplitude * INV_SQRT2 >= this.zcdThreshold
      this.locked = valid ? 1 : 0
      if (valid) {
        this.rms = amplitude * INV_SQRT2
        this.amplitude = amplitude
        this.freq = this.freqAvg
        this.rmsTotal = Math.sqrt(this.sqSum / n)
        this.dcOffset = this.dcSum / n
        this.dataReadyFlag = 1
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

  return {
    rms: this.rms,
    freq: this.freq,
    amplitude: this.amplitude,
    theta: this.theta,
    rms_total: this.rmsTotal,
    dc_offset: this.dcOffset,
    locked: this.locked,
  }
}

function dataReady() {
  if (this.dataReadyFlag) {
    this.dataReadyFlag = 0
    return 1
  }
  return 0
}

function get() {
  return {
    rms: this.rms,
    freq: this.freq,
    amplitude: this.amplitude,
    theta: this.theta,
    rms_total: this.rmsTotal,
    dc_offset: this.dcOffset,
    locked: this.locked,
  }
}

module.exports = { init, update, reset, dataReady, get }`

const baseFunctionModules: FunctionModuleDefinition[] = [
  {
    id: 'builtin.module.sogi',
    name: 'SOGI 正交信号发生器',
    description:
      '面向对象模块（对齐模板 dsp/sogi）：采样频率由工程 tickRate 提供，update(sample, grid_freq) 返回同相 alpha 与正交 beta（grid_freq 对应模板 SOGI_Init / SOGI_Set_Grid_Frequency 的 grid_freq）；特殊 getter 读取内部状态 alpha / beta。',
    libraryId: 'builtin-base',
    libraryName: '基础',
    source: SOGI_SOURCE,
    params: [],
    methods: [
      {
        name: 'update',
        label: '更新',
        inputs: [
          { id: 'sample', label: 'sample（采样值）' },
          { id: 'grid_freq', label: 'grid_freq（电网频率）', unit: 'Hz' },
        ],
        outputs: [
          { id: 'alpha', label: 'alpha', kind: 'number' },
          { id: 'beta', label: 'beta', kind: 'number' },
        ],
      },
      {
        name: 'reset',
        label: '复位',
        inputs: [],
        outputs: [],
      },
    ],
    getter: {
      name: 'get',
      label: '读取状态',
      fields: [
        { id: 'alpha', label: 'alpha 同相分量', kind: 'number' },
        { id: 'beta', label: 'beta 正交分量', kind: 'number' },
      ],
    },
  },
  {
    id: 'builtin.module.sliding',
    name: '滑动平均滤波（5点）',
    description:
      '面向对象模块（对齐模板 filter/sliding）：init(out_min, out_max, initial_value) 自动创建 5 点窗口；update(x) 返回滑动平均，reset(initial_value) 复位窗口；特殊 getter 读取内部输出。',
    libraryId: 'builtin-filter',
    libraryName: '滤波',
    source: SLIDING_SOURCE,
    params: [
      numberParam('out_min', '输出下限', -1e6, { step: 1 }),
      numberParam('out_max', '输出上限', 1e6, { step: 1 }),
      numberParam('initial_value', '初始值', 0, { step: 0.1 }),
    ],
    methods: [
      {
        name: 'update',
        label: '滑动平均',
        inputs: [{ id: 'x', label: 'x' }],
        outputs: [{ id: 'out', label: 'out', kind: 'number' }],
      },
      {
        name: 'reset',
        label: '复位窗口',
        inputs: [{ id: 'initial_value', label: '初始值' }],
        outputs: [{ id: 'out', label: 'out', kind: 'number' }],
      },
    ],
    getter: {
      name: 'get',
      label: '读取状态',
      fields: [{ id: 'out', label: '输出', kind: 'number' }],
    },
  },
  {
    id: 'builtin.module.sin-analyzer',
    name: '正弦分析器',
    description:
      '面向对象模块（对齐模板 measure/ac/sin_analyzer）：init(grid_freq, min_freq, max_freq, zcd_threshold) 自动调用，采样频率 measure_freq 由工程 tickRate 提供，grid_freq 对应模板 GRID_FREQUENCY（SOGI 中心频率限幅到 [min_freq, max_freq]）；update(sample) 按模板 out 字段顺序输出 rms / freq / amplitude / theta / rms_total / dc_offset / locked，data_ready 由单独的 dataReady() 方法按 Sin_Analyzer_Data_Ready() 语义读取并清除。',
    libraryId: 'builtin-measure',
    libraryName: '测量',
    source: SIN_ANALYZER_SOURCE,
    params: [
      numberParam('grid_freq', '电网额定频率（GRID_FREQUENCY）', 50, {
        unit: 'Hz',
        min: 0.1,
        step: 1,
        help: '对应模板 GRID_FREQUENCY，SOGI 中心频率按 [min_freq, max_freq] 限幅；采样频率 measure_freq 由工程 tickRate 提供',
      }),
      numberParam('min_freq', '最小频率', 45, { unit: 'Hz', min: 0, step: 1 }),
      numberParam('max_freq', '最大频率', 55, { unit: 'Hz', min: 0, step: 1 }),
      numberParam('zcd_threshold', '最小基波有效值', 0.01, { min: 0, step: 0.001 }),
    ],
    methods: [
      {
        name: 'update',
        label: '采样更新',
        inputs: [{ id: 'sample', label: '采样值', unit: 'V' }],
        outputs: [
          { id: 'rms', label: 'rms', unit: 'V', kind: 'number' },
          { id: 'freq', label: 'freq', unit: 'Hz', kind: 'number' },
          { id: 'amplitude', label: 'amplitude', unit: 'V', kind: 'number' },
          { id: 'theta', label: 'theta', unit: 'rad', kind: 'number' },
          { id: 'rms_total', label: 'rms_total', unit: 'V', kind: 'number' },
          { id: 'dc_offset', label: 'dc_offset', unit: 'V', kind: 'number' },
          { id: 'locked', label: 'locked', kind: 'bool' },
        ],
      },
      {
        name: 'reset',
        label: '复位',
        inputs: [],
        outputs: [],
      },
      {
        name: 'dataReady',
        label: '数据就绪',
        description: '按 template 语义读取并清除就绪标志；读取到新数据时本 tick 输出触发。',
        inputs: [],
        outputs: [{ id: 'data_ready', label: 'data_ready', kind: 'trigger' }],
      },
    ],
    getter: {
      name: 'get',
      label: '读取状态',
      fields: [
        { id: 'rms', label: '基波有效值 rms', unit: 'V', kind: 'number' },
        { id: 'freq', label: '频率 freq', unit: 'Hz', kind: 'number' },
        { id: 'amplitude', label: '幅值 amplitude', unit: 'V', kind: 'number' },
        { id: 'theta', label: '相位 theta', unit: 'rad', kind: 'number' },
        { id: 'rms_total', label: '真有效值 rms_total', unit: 'V', kind: 'number' },
        { id: 'dc_offset', label: '直流偏置 dc_offset', unit: 'V', kind: 'number' },
        { id: 'locked', label: '锁定 locked', kind: 'bool' },
      ],
    },
  },
  {
    id: 'builtin.module.pid',
    name: 'PID 控制器',
    description:
      '面向对象模块：init(kp, ki, kd, outMin, outMax, initialOutput) 自动调用；update(now, target) 输出增量式 PID，reset(initialOutput) 复位；初始化配置只在创建/复位时传入，特殊 getter 读取内部输出与上次误差。',
    libraryId: 'builtin-control',
    libraryName: '控制器',
    source: PID_SOURCE,
    params: [
      numberParam('kp', 'Kp', 1, { step: 0.01 }),
      numberParam('ki', 'Ki', 50, { step: 0.1 }),
      numberParam('kd', 'Kd（二阶差分增益）', 0.001, { step: 0.001 }),
      numberParam('out_min', '输出下限', -10, { step: 0.1 }),
      numberParam('out_max', '输出上限', 10, { step: 0.1 }),
      numberParam('initial_output', '初始输出', 0, { step: 0.1 }),
    ],
    methods: [
      {
        name: 'update',
        label: '更新',
        inputs: [
          { id: 'now', label: '反馈 now' },
          { id: 'target', label: '目标 target' },
        ],
        outputs: [{ id: 'out', label: 'out', kind: 'number' }],
      },
      {
        name: 'reset',
        label: '复位',
        inputs: [{ id: 'initial_output', label: '初始输出' }],
        outputs: [],
      },
    ],
    getter: {
      name: 'get',
      label: '读取状态',
      fields: [
        { id: 'out', label: '输出', kind: 'number' },
        { id: 'previousError', label: '上次误差', kind: 'number' },
      ],
    },
  },
  {
    id: 'builtin.module.qpr',
    name: 'QPR 控制器',
    description:
      '面向对象模块：init(kp, kr, f0, wc, outMin, outMax, initialOutput) 自动调用并计算 Tustin 系数（f0 / wc 仅初始化时固定）；update(now, target) 输出控制量；特殊 getter 读取内部输出、误差与谐振项。',
    libraryId: 'builtin-control',
    libraryName: '控制器',
    source: QPR_SOURCE,
    params: [
      numberParam('kp', 'Kp', 1, { step: 0.01 }),
      numberParam('kr', 'Kr', 100, { step: 1 }),
      numberParam('f0', '谐振频率 f0', 50, { unit: 'Hz', min: 0, step: 1 }),
      numberParam('wc', '带宽 wc', 5, { unit: 'Hz', min: 0, step: 0.1 }),
      numberParam('out_min', '输出下限', -10, { step: 0.1 }),
      numberParam('out_max', '输出上限', 10, { step: 0.1 }),
      numberParam('initial_output', '初始输出', 0, { step: 0.1 }),
    ],
    methods: [
      {
        name: 'update',
        label: '更新',
        inputs: [
          { id: 'now', label: '反馈 now' },
          { id: 'target', label: '目标 target' },
        ],
        outputs: [{ id: 'out', label: 'out', kind: 'number' }],
      },
      {
        name: 'reset',
        label: '复位',
        inputs: [{ id: 'initial_output', label: '初始输出' }],
        outputs: [],
      },
    ],
    getter: {
      name: 'get',
      label: '读取状态',
      fields: [
        { id: 'out', label: '输出', kind: 'number' },
        { id: 'error', label: '上次误差', kind: 'number' },
        { id: 'resonance', label: '谐振项', kind: 'number' },
      ],
    },
  },
]

export const builtinFunctionModules: FunctionModuleDefinition[] = [
  ...baseFunctionModules,
  ...builtinFunctionModulesExtra,
  ...builtinFunctionModulesTemplates,
]

export function findBuiltinFunctionModule(moduleId: string): FunctionModuleDefinition | undefined {
  return builtinFunctionModules.find((module) => module.id === moduleId)
}
