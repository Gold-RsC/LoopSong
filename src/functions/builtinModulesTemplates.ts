import type { ComponentParam, FunctionModuleDefinition } from '../schema/project'

function num(
  id: string,
  label: string,
  defaultValue: number,
  extra: Partial<Pick<ComponentParam, 'unit' | 'step' | 'min' | 'max' | 'help'>> = {},
): ComponentParam {
  return { id, label, kind: 'number', defaultValue, ...extra }
}

const LPF_SOURCE = `function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max)
}

function init(cutoffFreq, outMin, outMax, initialValue) {
  this.outMin = outMin
  this.outMax = outMax
  this.initialValue = initialValue
  this.alpha = 1 - Math.exp((-2 * 3.1415926 * cutoffFreq) / (this.tickRate || 20000))
  this.y1 = initialValue
  this.out = initialValue
}

function update(x) {
  this.y1 += this.alpha * (x - this.y1)
  this.out = clamp(this.y1, this.outMin, this.outMax)
  return this.out
}

function reset() {
  this.y1 = this.initialValue
  this.out = this.initialValue
  return this.out
}

function get() {
  return { out: this.out }
}

module.exports = { init, update, reset, get }`

const NOTCH_SOURCE = `function init(freq, q, initialValue) {
  const sampleFreq = this.tickRate || 20000
  const w0 = (2 * 3.1415926 * freq) / sampleFreq
  const alpha = Math.sin(w0) / (2 * q)
  const invA0 = 1 / (1 + alpha)
  this.b0 = invA0
  this.b1 = -2 * Math.cos(w0) * invA0
  this.b2 = invA0
  this.a1 = this.b1
  this.a2 = (1 - alpha) * invA0
  this.initialValue = initialValue
  this.x1 = initialValue
  this.x2 = initialValue
  this.y1 = initialValue
  this.y2 = initialValue
  this.out = initialValue
}

function update(x) {
  const y =
    this.b0 * x +
    this.b1 * this.x1 +
    this.b2 * this.x2 -
    this.a1 * this.y1 -
    this.a2 * this.y2
  this.x2 = this.x1
  this.x1 = x
  this.y2 = this.y1
  this.y1 = y
  this.out = y
  return y
}

function reset() {
  this.x1 = this.initialValue
  this.x2 = this.initialValue
  this.y1 = this.initialValue
  this.y2 = this.initialValue
  this.out = this.initialValue
  return this.out
}

function get() {
  return { out: this.out }
}

module.exports = { init, update, reset, get }`

const GOERTZEL_SOURCE = `const MATH_PI = 3.1415926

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

function init(targetFreq, windowSize) {
  const sampleFreq = this.tickRate || 20000
  this.windowSize = windowSize
  const w = (2 * 3.1415926 * targetFreq) / sampleFreq
  this.sinW = Math.sin(w)
  this.cosW = Math.cos(w)
  this.coeff = 2 * this.cosW
  this.magScale = windowSize > 0 ? 2 / windowSize : 0
  this.s1 = 0
  this.s2 = 0
  this.count = 0
  this.magnitude = 0
  this.phase = 0
  this.ready = false
}

function reset() {
  this.s1 = 0
  this.s2 = 0
  this.count = 0
  this.magnitude = 0
  this.phase = 0
  this.ready = false
}

function update(sample) {
  this.ready = false
  const s0 = sample + this.coeff * this.s1 - this.s2
  this.s2 = this.s1
  this.s1 = s0
  this.count += 1
  if (this.count >= this.windowSize) {
    const real = this.s1 * this.cosW - this.s2
    const imag = this.s1 * this.sinW
    this.magnitude = Math.sqrt(real * real + imag * imag) * this.magScale
    this.phase = fastAtan2(imag, real)
    this.ready = true
    this.s1 = 0
    this.s2 = 0
    this.count = 0
  }
  return { magnitude: this.magnitude, phase: this.phase, ready: this.ready ? 1 : 0 }
}

function get() {
  return { magnitude: this.magnitude, phase: this.phase, ready: this.ready ? 1 : 0 }
}

module.exports = { init, update, reset, get }`

const THD_SOURCE = `const THD_MAX_ORDER = 15

function makeGoertzel(sampleFreq, targetFreq, windowSize) {
  const w = (2 * 3.1415926 * targetFreq) / sampleFreq
  const cosW = Math.cos(w)
  const sinW = Math.sin(w)
  return {
    sinW,
    cosW,
    coeff: 2 * cosW,
    magScale: windowSize > 0 ? 2 / windowSize : 0,
    s1: 0,
    s2: 0,
    count: 0,
    magnitude: 0,
    phase: 0,
    ready: false,
  }
}

function resetGoertzel(gz) {
  gz.s1 = 0
  gz.s2 = 0
  gz.count = 0
  gz.magnitude = 0
  gz.phase = 0
  gz.ready = false
}

function updateGoertzel(gz, sample, windowSize) {
  gz.ready = false
  const s0 = sample + gz.coeff * gz.s1 - gz.s2
  gz.s2 = gz.s1
  gz.s1 = s0
  gz.count += 1
  if (gz.count >= windowSize) {
    const real = gz.s1 * gz.cosW - gz.s2
    const imag = gz.s1 * gz.sinW
    gz.magnitude = Math.sqrt(real * real + imag * imag) * gz.magScale
    gz.phase = 0
    gz.ready = true
    gz.s1 = 0
    gz.s2 = 0
    gz.count = 0
  }
  return gz.magnitude
}

function init(fundamentalFreq, maxOrder) {
  const sampleFreq = this.tickRate || 20000
  this.fundamentalFreq = fundamentalFreq
  this.windowSize = Math.floor(sampleFreq / fundamentalFreq)
  this.maxOrder = Math.min(THD_MAX_ORDER, maxOrder)
  this.gz = [null]
  for (let h = 1; h <= THD_MAX_ORDER; h += 1) {
    this.gz.push(makeGoertzel(sampleFreq, fundamentalFreq * h, this.windowSize))
  }
  this.fundamental = 0
  this.thd = 0
  this.dataReadyFlag = 0
}

function reset() {
  for (let h = 1; h <= THD_MAX_ORDER; h += 1) {
    resetGoertzel(this.gz[h])
  }
  this.fundamental = 0
  this.thd = 0
  this.dataReadyFlag = 0
}

function update(sample) {
  for (let h = 1; h <= this.maxOrder; h += 1) {
    updateGoertzel(this.gz[h], sample, this.windowSize)
  }
  if (this.gz[1].ready) {
    let sumSquare = 0
    for (let h = 2; h <= this.maxOrder; h += 1) {
      const magnitude = this.gz[h].magnitude
      sumSquare += magnitude * magnitude
    }
    this.fundamental = this.gz[1].magnitude
    this.thd = this.fundamental > 1e-9 ? Math.sqrt(sumSquare) / this.fundamental : 0
    this.dataReadyFlag = 1
  }
  return { fundamental: this.fundamental, thd: this.thd }
}

function dataReady() {
  if (this.dataReadyFlag) {
    this.dataReadyFlag = 0
    return 1
  }
  return 0
}

function get() {
  return { fundamental: this.fundamental, thd: this.thd }
}

module.exports = { init, update, reset, dataReady, get }`

const PROTECT_SOURCE = `function init(overThreshold, underThreshold, hysteresis, tripCount) {
  this.overThreshold = overThreshold
  this.underThreshold = underThreshold
  this.hysteresis = hysteresis
  this.tripCount = tripCount > 0 ? tripCount : 1
  this.over = false
  this.under = false
  this.overCount = 0
  this.underCount = 0
  this.tripped = false
}

function reset() {
  this.overCount = 0
  this.underCount = 0
  this.tripped = false
  this.over = false
  this.under = false
}

function update(value) {
  if (value > this.overThreshold) {
    this.over = true
  } else if (value < this.overThreshold - this.hysteresis) {
    this.over = false
  }

  if (value < this.underThreshold) {
    this.under = true
  } else if (value > this.underThreshold + this.hysteresis) {
    this.under = false
  }

  if (this.over) {
    if (this.overCount < this.tripCount) {
      this.overCount += 1
    }
  } else {
    this.overCount = 0
  }

  if (this.under) {
    if (this.underCount < this.tripCount) {
      this.underCount += 1
    }
  } else {
    this.underCount = 0
  }

  if (this.overCount >= this.tripCount || this.underCount >= this.tripCount) {
    this.tripped = true
  }

  return {
    over: this.over ? 1 : 0,
    under: this.under ? 1 : 0,
    tripped: this.tripped ? 1 : 0,
  }
}

function get() {
  return {
    over: this.over ? 1 : 0,
    under: this.under ? 1 : 0,
    tripped: this.tripped ? 1 : 0,
    over_count: this.overCount,
    under_count: this.underCount,
  }
}

module.exports = { init, update, reset, get }`

const CV_CC_SOURCE = `function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max)
}

function init(kpV, kiV, kpI, kiI, switchMargin, outMin, outMax, initialOutput) {
  this.kpV = kpV
  this.kiV = kiV
  this.kpI = kpI
  this.kiI = kiI
  this.switchMargin = switchMargin
  this.outMin = outMin
  this.outMax = outMax
  this.initialOutput = initialOutput
  resetState.call(this, initialOutput)
}

function resetState(initialOutput) {
  this.vPrevError = 0
  this.iPrevError = 0
  this.vOutput = initialOutput
  this.iOutput = initialOutput
  this.mode = 0
  this.out = initialOutput
}

function reset(initialOutput) {
  resetState.call(this, initialOutput)
  return { duty: this.out }
}

function update(vOut, iOut, vTarget, iTarget) {
  const errV = vTarget - vOut
  const deltaV = this.kpV * (errV - this.vPrevError) + this.kiV * errV
  this.vPrevError = errV
  this.vOutput = clamp(this.vOutput + deltaV, this.outMin, this.outMax)

  const errI = iTarget - iOut
  const deltaI = this.kpI * (errI - this.iPrevError) + this.kiI * errI
  this.iPrevError = errI
  this.iOutput = clamp(this.iOutput + deltaI, this.outMin, this.outMax)

  const dutyV = this.vOutput
  const dutyI = this.iOutput

  if (this.mode === 0) {
    if (iOut > iTarget) {
      this.mode = 1
    }
  } else if (iOut < iTarget - this.switchMargin) {
    this.mode = 0
  }

  let duty
  if (this.mode === 1) {
    duty = dutyI
    this.vOutput = clamp(dutyI, this.outMin, this.outMax)
  } else {
    duty = dutyV
    this.iOutput = clamp(dutyV, this.outMin, this.outMax)
  }

  this.out = clamp(duty, this.outMin, this.outMax)
  return { duty: this.out }
}

function get() {
  return {
    duty: this.out,
    mode: this.mode,
    voltage_output: this.vOutput,
    current_output: this.iOutput,
  }
}

module.exports = { init, update, reset, get }`

const DROOP_SOURCE = `function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max)
}

function init(freqNoload, ampNoload, m, n, filterCutoff) {
  this.freqNoload = freqNoload
  this.ampNoload = ampNoload
  this.m = m
  this.n = n
  this.pMax = m > 0 ? freqNoload / m : 0
  this.qMax = n > 0 ? ampNoload / n : 0
  this.alpha = 1 - Math.exp((-2 * 3.1415926 * filterCutoff) / (this.tickRate || 20000))
  this.reset()
}

function reset() {
  this.pY = 0
  this.qY = 0
  this.outFreq = this.freqNoload
  this.outAmplitude = this.ampNoload
  return { freq: this.outFreq, amplitude: this.outAmplitude }
}

function update(p, q) {
  this.pY += this.alpha * (p - this.pY)
  this.qY += this.alpha * (q - this.qY)
  const pFilt = clamp(this.pY, -this.pMax, this.pMax)
  const qFilt = clamp(this.qY, -this.qMax, this.qMax)
  this.outFreq = this.freqNoload - this.m * pFilt
  this.outAmplitude = this.ampNoload - this.n * qFilt
  return { freq: this.outFreq, amplitude: this.outAmplitude }
}

function get() {
  return {
    freq: this.outFreq,
    amplitude: this.outAmplitude,
    p_filtered: this.pY,
    q_filtered: this.qY,
  }
}

module.exports = { init, update, reset, get }`

export const builtinFunctionModulesTemplates: FunctionModuleDefinition[] = [
  {
    id: 'builtin.module.lpf',
    name: '一阶低通滤波',
    description:
      '面向对象模块（对齐模板 dsp/lpf）：init(cutoff_freq, out_min, out_max, initial_value) 自动调用，采样频率取工程 tickRate；update(x) 输出一阶 IIR 低通结果。',
    libraryId: 'builtin-filter',
    libraryName: '滤波',
    source: LPF_SOURCE,
    params: [
      num('cutoff_freq', '截止频率', 100, { unit: 'Hz', step: 1, min: 0.01 }),
      num('out_min', '输出下限', -1e6, { step: 1 }),
      num('out_max', '输出上限', 1e6, { step: 1 }),
      num('initial_value', '初始值', 0, { step: 0.1 }),
    ],
    methods: [
      {
        name: 'update',
        label: '滤波更新',
        inputs: [{ id: 'x', label: 'x' }],
        outputs: [{ id: 'y', label: 'y', kind: 'number' }],
      },
      {
        name: 'reset',
        label: '复位',
        inputs: [],
        outputs: [{ id: 'y', label: 'y', kind: 'number' }],
      },
    ],
    getter: {
      name: 'get',
      label: '读取状态',
      fields: [{ id: 'out', label: '滤波输出', kind: 'number' }],
    },
  },
  {
    id: 'builtin.module.notch',
    name: '二阶陷波滤波',
    description:
      '面向对象模块（对齐模板 dsp/notch）：init(freq, q, initial_value) 自动调用，采样频率取工程 tickRate；update(x) 输出中心频率严格为 0 的二阶 IIR 陷波结果。',
    libraryId: 'builtin-filter',
    libraryName: '滤波',
    source: NOTCH_SOURCE,
    params: [
      num('freq', '陷波中心频率', 50, { unit: 'Hz', step: 1, min: 0.01 }),
      num('q', '品质因数 Q', 30, { step: 1, min: 0.1 }),
      num('initial_value', '初始值', 0, { step: 0.1 }),
    ],
    methods: [
      {
        name: 'update',
        label: '滤波更新',
        inputs: [{ id: 'x', label: 'x' }],
        outputs: [{ id: 'y', label: 'y', kind: 'number' }],
      },
      {
        name: 'reset',
        label: '复位',
        inputs: [],
        outputs: [{ id: 'y', label: 'y', kind: 'number' }],
      },
    ],
    getter: {
      name: 'get',
      label: '读取状态',
      fields: [{ id: 'out', label: '陷波输出', kind: 'number' }],
    },
  },
  {
    id: 'builtin.module.goertzel',
    name: 'Goertzel 单频 DFT',
    description:
      '面向对象模块（对齐模板 dsp/goertzel）：init(target_freq, window_size) 自动调用，采样频率取工程 tickRate；update(sample) 每个窗口输出一次幅值、相位与单拍 ready 脉冲。',
    libraryId: 'builtin-measure',
    libraryName: '测量',
    source: GOERTZEL_SOURCE,
    params: [
      num('target_freq', '目标频率', 50, { unit: 'Hz', step: 1, min: 0.01 }),
      num('window_size', '窗口点数', 1000, { step: 1, min: 0 }),
    ],
    methods: [
      {
        name: 'update',
        label: '采样更新',
        inputs: [{ id: 'sample', label: '采样值' }],
        outputs: [
          { id: 'magnitude', label: '幅值', kind: 'number' },
          { id: 'phase', label: '相位', unit: 'rad', kind: 'number' },
          { id: 'ready', label: '本拍产出', kind: 'bool' },
        ],
      },
      { name: 'reset', label: '复位', inputs: [], outputs: [] },
    ],
    getter: {
      name: 'get',
      label: '读取状态',
      fields: [
        { id: 'magnitude', label: '幅值', kind: 'number' },
        { id: 'phase', label: '相位', unit: 'rad', kind: 'number' },
        { id: 'ready', label: '本拍产出', kind: 'bool' },
      ],
    },
  },
  {
    id: 'builtin.module.thd',
    name: 'THD 总谐波畸变率',
    description:
      '面向对象模块（对齐模板 measure/ac/thd）：init(fundamental_freq, max_order) 自动调用，采样频率取工程 tickRate；update(sample) 输出基波幅值与 THD，dataReady() 读取并清除每个基波周期一次的就绪标志。',
    libraryId: 'builtin-measure',
    libraryName: '测量',
    source: THD_SOURCE,
    params: [
      num('fundamental_freq', '基波频率', 50, { unit: 'Hz', step: 1, min: 0.01 }),
      num('max_order', '最高分析次数（≤15）', 15, { step: 1, min: 1, max: 15 }),
    ],
    methods: [
      {
        name: 'update',
        label: '采样更新',
        inputs: [{ id: 'sample', label: '采样值' }],
        outputs: [
          { id: 'fundamental', label: '基波幅值', kind: 'number' },
          { id: 'thd', label: 'THD', kind: 'number' },
        ],
      },
      { name: 'reset', label: '复位', inputs: [], outputs: [] },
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
        { id: 'fundamental', label: '基波幅值', kind: 'number' },
        { id: 'thd', label: 'THD', kind: 'number' },
      ],
    },
  },
  {
    id: 'builtin.module.protect',
    name: '阈值保护',
    description:
      '面向对象模块（对齐模板 control/common/protect）：init(over_threshold, under_threshold, hysteresis, trip_count) 自动调用；update(value) 输出带回差、计数去抖与锁存的 over / under / tripped。',
    libraryId: 'builtin-control',
    libraryName: '控制器',
    source: PROTECT_SOURCE,
    params: [
      num('over_threshold', '上阈值（过压/过流）', 1, { step: 0.1 }),
      num('under_threshold', '下阈值（欠压）', 0, { step: 0.1 }),
      num('hysteresis', '回差', 0.1, { step: 0.01, min: 0 }),
      num('trip_count', '连续越限拍数（0 按 1 处理）', 1, { step: 1, min: 0 }),
    ],
    methods: [
      {
        name: 'update',
        label: '保护更新',
        inputs: [{ id: 'value', label: '监测值' }],
        outputs: [
          { id: 'over', label: '越上阈值', kind: 'bool' },
          { id: 'under', label: '越下阈值', kind: 'bool' },
          { id: 'tripped', label: '已跳闸（锁存）', kind: 'bool' },
        ],
      },
      { name: 'reset', label: '复位', inputs: [], outputs: [] },
    ],
    getter: {
      name: 'get',
      label: '读取状态',
      fields: [
        { id: 'over', label: '越上阈值', kind: 'bool' },
        { id: 'under', label: '越下阈值', kind: 'bool' },
        { id: 'tripped', label: '已跳闸（锁存）', kind: 'bool' },
        { id: 'over_count', label: '上阈值连续越限拍数', kind: 'number' },
        { id: 'under_count', label: '下阈值连续越限拍数', kind: 'number' },
      ],
    },
  },
  {
    id: 'builtin.module.cv-cc',
    name: 'CV/CC 双环控制器',
    description:
      '面向对象模块（对齐模板 control/dc/cv_cc）：init(kp_v, ki_v, kp_i, ki_i, switch_margin, out_min, out_max, initial_output) 自动调用；update(v_out, i_out, v_target, i_target) 输出占空比，带模式回差与无扰切换。',
    libraryId: 'builtin-control',
    libraryName: '控制器',
    source: CV_CC_SOURCE,
    params: [
      num('kp_v', '电压环 Kp', 1, { step: 0.01 }),
      num('ki_v', '电压环 Ki', 50, { step: 0.1 }),
      num('kp_i', '电流环 Kp', 1, { step: 0.01 }),
      num('ki_i', '电流环 Ki', 50, { step: 0.1 }),
      num('switch_margin', '模式切换回差', 0.1, { unit: 'A', step: 0.01, min: 0 }),
      num('out_min', '占空比下限', 0, { step: 0.01 }),
      num('out_max', '占空比上限', 1, { step: 0.01 }),
      num('initial_output', '初始占空比', 0, { step: 0.01 }),
    ],
    methods: [
      {
        name: 'update',
        label: '更新',
        inputs: [
          { id: 'v_out', label: '实测输出电压', unit: 'V' },
          { id: 'i_out', label: '实测输出电流', unit: 'A' },
          { id: 'v_target', label: '恒压目标', unit: 'V' },
          { id: 'i_target', label: '恒流目标', unit: 'A' },
        ],
        outputs: [{ id: 'duty', label: '占空比', kind: 'number' }],
      },
      {
        name: 'reset',
        label: '复位',
        inputs: [{ id: 'initial_output', label: '初始占空比' }],
        outputs: [{ id: 'duty', label: '占空比', kind: 'number' }],
      },
    ],
    getter: {
      name: 'get',
      label: '读取状态',
      fields: [
        { id: 'duty', label: '占空比', kind: 'number' },
        { id: 'mode', label: '模式（0=CV，1=CC）', kind: 'number' },
        { id: 'voltage_output', label: '电压环输出', kind: 'number' },
        { id: 'current_output', label: '电流环输出', kind: 'number' },
      ],
    },
  },
  {
    id: 'builtin.module.droop',
    name: '下垂控制',
    description:
      '面向对象模块（对齐模板 control/ac/droop）：init(freq_noload, amp_noload, m, n, filter_cutoff) 自动调用，采样频率取工程 tickRate；update(p, q) 输出下垂后的频率与电压幅值，P/Q 内置一阶低通与限幅。',
    libraryId: 'builtin-control',
    libraryName: '控制器',
    source: DROOP_SOURCE,
    params: [
      num('freq_noload', '空载频率 f0', 50, { unit: 'Hz', step: 0.1 }),
      num('amp_noload', '空载电压幅值 V0', 1, { unit: 'V', step: 0.01 }),
      num('m', '有功-频率下垂系数 m', 0, { unit: 'Hz/W', step: 0.001, min: 0 }),
      num('n', '无功-电压下垂系数 n', 0, { unit: 'V/var', step: 0.001, min: 0 }),
      num('filter_cutoff', 'P/Q 低通截止频率', 10, { unit: 'Hz', step: 1, min: 0.01 }),
    ],
    methods: [
      {
        name: 'update',
        label: '下垂更新',
        inputs: [
          { id: 'p', label: '有功功率', unit: 'W' },
          { id: 'q', label: '无功功率', unit: 'var' },
        ],
        outputs: [
          { id: 'freq', label: '输出频率', unit: 'Hz', kind: 'number' },
          { id: 'amplitude', label: '输出幅值', unit: 'V', kind: 'number' },
        ],
      },
      {
        name: 'reset',
        label: '复位',
        inputs: [],
        outputs: [
          { id: 'freq', label: '输出频率', unit: 'Hz', kind: 'number' },
          { id: 'amplitude', label: '输出幅值', unit: 'V', kind: 'number' },
        ],
      },
    ],
    getter: {
      name: 'get',
      label: '读取状态',
      fields: [
        { id: 'freq', label: '输出频率', unit: 'Hz', kind: 'number' },
        { id: 'amplitude', label: '输出幅值', unit: 'V', kind: 'number' },
        { id: 'p_filtered', label: '有功低通状态', unit: 'W', kind: 'number' },
        { id: 'q_filtered', label: '无功低通状态', unit: 'var', kind: 'number' },
      ],
    },
  },
]
