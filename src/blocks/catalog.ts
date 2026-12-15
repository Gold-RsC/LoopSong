export type BlockCategoryId =
  'source' | 'math' | 'logic' | 'controller' | 'scope' | 'component' | 'function'

export interface BlockCategory {
  id: BlockCategoryId
  label: string
  color: string
}

export interface PortDef {
  id: string
  label: string
  unit?: string
  optional?: boolean
  /** 函数接口显式声明的信号语义；其他元件仍由结构推导。 */
  kind?: 'number' | 'bool' | 'trigger'
}

export interface TriggerDef {
  period: number
  offset: number
  priority: number
}

export type ParamField =
  | {
      kind: 'number'
      key: string
      label: string
      unit?: string
      min?: number
      max?: number
      step?: number
      help?: string
    }
  | {
      kind: 'select'
      key: string
      label: string
      options: { value: string; label: string }[]
      help?: string
    }
  | { kind: 'boolean'; key: string; label: string; help?: string }
  | { kind: 'text'; key: string; label: string; help?: string }
  | { kind: 'json'; key: string; label: string; help?: string }

export interface BlockDefinition {
  type: string
  label: string
  category: BlockCategoryId
  description: string
  inputs: PortDef[]
  outputs: PortDef[]
  defaultTrigger: TriggerDef
  defaultParams: Record<string, unknown>
  fields: ParamField[]
  /** 连续块每个 tick 更新，period / offset 固定为 1 / 0。 */
  continuous?: boolean
  /** 直接显示在节点上的参数键。 */
  nodeFields?: string[]
  /**
   * 历史遗留的参数映射：某些输入端口在旧工程里把直接设定值存在 params 对应键中。
   * 统一输入设定值后，它们作为未连接时的默认直接值；端口实际接线时自动停用。
   */
  inputParamMap?: Record<string, string>
  /** 内部/组件专用块，不在主元件库显示。 */
  hidden?: boolean
  /** 组件实例的动态定义。 */
  isComponent?: boolean
  /** 用户函数实例的动态定义。 */
  isFunction?: boolean
  /** 组件实例内部块各自触发，隐藏实例触发设置。 */
  hideTrigger?: boolean
}

/** 常量源天然是常量表达式，必须固定启用 constexpr，不能关闭。 */
export function isForcedConstexprType(type: string): boolean {
  return type === 'constant' || type === 'componentParam'
}

export const blockCategories: BlockCategory[] = [
  { id: 'source', label: '信号源', color: '#f2b94b' },
  { id: 'math', label: '数学 / 对象', color: '#9b8cff' },
  { id: 'logic', label: '逻辑', color: '#f0719b' },
  { id: 'controller', label: '控制器', color: '#4ea8ff' },
  { id: 'scope', label: '示波器', color: '#3ecf8e' },
  { id: 'component', label: '组件', color: '#ff9f6b' },
  { id: 'function', label: '函数', color: '#8f7cff' },
]

const trigger = (): TriggerDef => ({ period: 1, offset: 0, priority: 0 })

const controllerInputs: PortDef[] = [
  { id: 'r', label: 'r', unit: '参考' },
  { id: 'y', label: 'y', unit: '反馈' },
  { id: 'ff', label: 'ff', unit: '前馈 · 未接=0', optional: true },
]

const controllerOutputs: PortDef[] = [{ id: 'u', label: 'u', unit: '控制量' }]

const controllerCommonFields: ParamField[] = [
  { kind: 'number', key: 'outMin', label: '输出下限', step: 0.1 },
  { kind: 'number', key: 'outMax', label: '输出上限', step: 0.1 },
  {
    kind: 'number',
    key: 'initialOutput',
    label: '复位初值',
    step: 0.1,
    help: '复位后的输出 / 增量累加器初值',
  },
  {
    kind: 'boolean',
    key: 'ffEnabled',
    label: '启用前馈',
    help: 'ff 端口未连接时按 0 处理，不影响控制',
  },
]

export const blockDefinitions: BlockDefinition[] = [
  {
    type: 'variable',
    label: '变量',
    category: 'source',
    description:
      '可被写入的数值变量：set 端口接线或设定常数时从第一拍起直接输出该值，否则输出初始值。',
    inputs: [{ id: 'set', label: 'set', unit: '写入', optional: true }],
    outputs: [{ id: 'v', label: 'v', unit: '数值' }],
    defaultTrigger: trigger(),
    defaultParams: { initial: 0 },
    fields: [{ kind: 'number', key: 'initial', label: '初始值' }],
  },
  {
    type: 'constant',
    label: '常量',
    category: 'source',
    description: '输出固定数值，用作公式系数与门限。',
    inputs: [],
    outputs: [{ id: 'v', label: 'v', unit: '数值' }],
    defaultTrigger: trigger(),
    defaultParams: { value: 1 },
    fields: [{ kind: 'number', key: 'value', label: '数值' }],
    continuous: true,
    nodeFields: ['value'],
  },
  {
    type: 'clock',
    label: '仿真时钟',
    category: 'source',
    description: '输出当前仿真时间 t 与步长 dt = 1 / tickRate，供离散算法使用。',
    inputs: [],
    outputs: [
      { id: 't', label: 't', unit: 's' },
      { id: 'dt', label: 'dt', unit: 's' },
    ],
    defaultTrigger: trigger(),
    defaultParams: {},
    fields: [],
    continuous: true,
  },
  {
    type: 'function',
    label: '函数发生器',
    category: 'source',
    description: '正弦 / 方波 / 斜坡等信号源，幅值 / 频率 / 相位 / 偏置可接变量。',
    inputs: [
      { id: 'amplitude', label: '幅值', optional: true },
      { id: 'frequency', label: '频率', unit: 'Hz', optional: true },
      { id: 'phase', label: '相位', unit: 'rad', optional: true },
      { id: 'offset', label: '偏置', optional: true },
    ],
    outputs: [{ id: 'y', label: 'y', unit: '输出' }],
    defaultTrigger: trigger(),
    defaultParams: {
      waveform: 'sine',
      amplitude: 1,
      frequency: 50,
      phase: 0,
      offset: 0,
      duty: 0.5,
      startTime: 0,
      softStart: 0,
      noiseSeed: 1,
    },
    fields: [
      {
        kind: 'select',
        key: 'waveform',
        label: '波形',
        options: [
          { value: 'sine', label: '正弦' },
          { value: 'cosine', label: '余弦' },
          { value: 'square', label: '方波' },
          { value: 'triangle', label: '三角波' },
          { value: 'sawtooth', label: '锯齿波' },
          { value: 'pulse', label: '脉冲' },
          { value: 'step', label: '阶跃' },
          { value: 'ramp', label: '斜坡' },
          { value: 'dc', label: '直流' },
          { value: 'noise', label: '噪声' },
        ],
      },
      { kind: 'number', key: 'amplitude', label: '幅值', step: 0.1 },
      { kind: 'number', key: 'frequency', label: '频率', unit: 'Hz', step: 1 },
      { kind: 'number', key: 'phase', label: '相位', unit: 'rad', step: 0.1 },
      { kind: 'number', key: 'offset', label: '偏置', step: 0.1 },
      { kind: 'number', key: 'duty', label: '占空比', min: 0, max: 1, step: 0.01 },
      { kind: 'number', key: 'startTime', label: '起始时间', unit: 's', min: 0, step: 0.01 },
      { kind: 'number', key: 'softStart', label: '软启动时间', unit: 's', min: 0, step: 0.01 },
      { kind: 'number', key: 'noiseSeed', label: '噪声种子', step: 1 },
    ],
  },
  {
    type: 'pOnly',
    label: 'P-only',
    category: 'controller',
    hidden: true,
    description: '纯比例控制器，输出 Kp·e。',
    inputs: controllerInputs,
    outputs: controllerOutputs,
    defaultTrigger: trigger(),
    defaultParams: { kp: 1, outMin: -10, outMax: 10, initialOutput: 0, ffEnabled: false },
    fields: [{ kind: 'number', key: 'kp', label: 'Kp', step: 0.01 }, ...controllerCommonFields],
  },
  {
    type: 'pi',
    label: 'PI',
    category: 'controller',
    hidden: true,
    description: '增量式 PI（与 STM32 模板同步）：Δu = Kp·Δe + Ki·e。',
    inputs: controllerInputs,
    outputs: controllerOutputs,
    defaultTrigger: trigger(),
    defaultParams: {
      kp: 1,
      ki: 50,
      outMin: -10,
      outMax: 10,
      initialOutput: 0,
      ffEnabled: false,
    },
    fields: [
      { kind: 'number', key: 'kp', label: 'Kp', step: 0.01 },
      {
        kind: 'number',
        key: 'ki',
        label: 'Ki',
        step: 0.1,
        help: '每次触发累加 Ki·e，不乘 dt（与模板一致）',
      },
      ...controllerCommonFields,
    ],
  },
  {
    type: 'pd',
    label: 'PD',
    category: 'controller',
    hidden: true,
    description: '增量式 PD：Kp·Δe + Kd·de/dt，微分项带一阶低通。',
    inputs: controllerInputs,
    outputs: controllerOutputs,
    defaultTrigger: trigger(),
    defaultParams: {
      kp: 1,
      kd: 0.001,
      tf: 0.001,
      outMin: -10,
      outMax: 10,
      initialOutput: 0,
      ffEnabled: false,
    },
    fields: [
      { kind: 'number', key: 'kp', label: 'Kp', step: 0.01 },
      {
        kind: 'number',
        key: 'kd',
        label: 'Kd',
        unit: 's',
        step: 0.001,
        help: '微分时间常数，D = Kd·de/dt',
      },
      { kind: 'number', key: 'tf', label: '微分低通 Tf', unit: 's', min: 0, step: 0.0001 },
      ...controllerCommonFields,
    ],
  },
  {
    type: 'pid',
    label: 'PID',
    category: 'controller',
    hidden: true,
    description: '增量式 PID：Kp·Δe + Ki·e + Kd·de/dt；输出限幅即抗饱和。',
    inputs: controllerInputs,
    outputs: controllerOutputs,
    defaultTrigger: trigger(),
    defaultParams: {
      kp: 1,
      ki: 50,
      kd: 0.001,
      tf: 0.001,
      derivativeMode: 'error',
      outMin: -10,
      outMax: 10,
      initialOutput: 0,
      ffEnabled: false,
    },
    fields: [
      { kind: 'number', key: 'kp', label: 'Kp', step: 0.01 },
      {
        kind: 'number',
        key: 'ki',
        label: 'Ki',
        step: 0.1,
        help: '每次触发累加 Ki·e，不乘 dt（与模板一致）',
      },
      {
        kind: 'number',
        key: 'kd',
        label: 'Kd',
        unit: 's',
        step: 0.001,
        help: '微分时间常数，D = Kd·de/dt',
      },
      { kind: 'number', key: 'tf', label: '微分低通 Tf', unit: 's', min: 0, step: 0.0001 },
      {
        kind: 'select',
        key: 'derivativeMode',
        label: '微分对象',
        options: [
          { value: 'error', label: '误差 e' },
          { value: 'measurement', label: '测量 -y' },
        ],
      },
      ...controllerCommonFields,
    ],
  },
  {
    type: 'pr',
    label: 'PR',
    category: 'controller',
    hidden: true,
    description: '理想比例谐振控制器，适合交流量跟踪。',
    inputs: controllerInputs,
    outputs: controllerOutputs,
    defaultTrigger: trigger(),
    defaultParams: {
      kp: 1,
      kr: 100,
      f0: 50,
      outMin: -10,
      outMax: 10,
      initialOutput: 0,
      ffEnabled: false,
    },
    fields: [
      { kind: 'number', key: 'kp', label: 'Kp', step: 0.01 },
      { kind: 'number', key: 'kr', label: 'Kr', step: 1 },
      { kind: 'number', key: 'f0', label: '谐振频率 f0', unit: 'Hz', step: 1 },
      ...controllerCommonFields,
    ],
  },
  {
    type: 'qpr',
    label: 'QPR',
    category: 'controller',
    hidden: true,
    description: '准比例谐振控制器，带带宽 wc，适合电网频率波动。',
    inputs: controllerInputs,
    outputs: controllerOutputs,
    defaultTrigger: trigger(),
    defaultParams: {
      kp: 1,
      kr: 100,
      f0: 50,
      wc: 5,
      outMin: -10,
      outMax: 10,
      initialOutput: 0,
      ffEnabled: false,
    },
    fields: [
      { kind: 'number', key: 'kp', label: 'Kp', step: 0.01 },
      { kind: 'number', key: 'kr', label: 'Kr', step: 1 },
      { kind: 'number', key: 'f0', label: '谐振频率 f0', unit: 'Hz', step: 1 },
      { kind: 'number', key: 'wc', label: '带宽 wc', unit: 'Hz', min: 0, step: 0.1 },
      ...controllerCommonFields,
    ],
  },
  {
    type: 'sum',
    label: '求和',
    category: 'math',
    description: '多输入加权求和，符号可配置。',
    inputs: [
      { id: 'a', label: 'a', optional: true },
      { id: 'b', label: 'b', optional: true },
      { id: 'c', label: 'c', optional: true },
      { id: 'd', label: 'd', optional: true },
    ],
    outputs: [{ id: 'y', label: 'y', unit: '和' }],
    defaultTrigger: trigger(),
    defaultParams: { signs: [1, 1, 1, 1] },
    fields: [
      {
        kind: 'json',
        key: 'signs',
        label: '输入符号',
        help: '长度为 4 的数组，例如 [1,-1,0,0]',
      },
    ],
  },
  {
    type: 'gain',
    label: '增益',
    category: 'math',
    description: 'y = K·u。',
    inputs: [{ id: 'u', label: 'u' }],
    outputs: [{ id: 'y', label: 'y', unit: '输出' }],
    defaultTrigger: trigger(),
    defaultParams: { k: 1 },
    fields: [{ kind: 'number', key: 'k', label: '增益 K', step: 0.1 }],
  },
  {
    type: 'multiply',
    label: '乘法',
    category: 'math',
    description: 'y = a·b。',
    inputs: [
      { id: 'a', label: 'a' },
      { id: 'b', label: 'b' },
    ],
    outputs: [{ id: 'y', label: 'y', unit: '乘积' }],
    defaultTrigger: trigger(),
    defaultParams: {},
    fields: [],
  },
  {
    type: 'divide',
    label: '除法',
    category: 'math',
    description: 'y = a / b；除数为 0 时输出 0。',
    inputs: [
      { id: 'a', label: 'a', unit: '分子' },
      { id: 'b', label: 'b', unit: '分母' },
    ],
    outputs: [{ id: 'y', label: 'y', unit: '商' }],
    defaultTrigger: trigger(),
    defaultParams: {},
    fields: [],
  },
  {
    type: 'integrator',
    label: '积分器',
    category: 'math',
    description: 'y += u·dt（Euler）。',
    continuous: true,
    inputs: [{ id: 'u', label: 'u' }],
    outputs: [{ id: 'y', label: 'y', unit: '积分' }],
    defaultTrigger: trigger(),
    defaultParams: { initial: 0 },
    fields: [{ kind: 'number', key: 'initial', label: '初值' }],
  },
  {
    type: 'saturation',
    label: '饱和 / 限幅',
    category: 'math',
    description: 'y = clamp(u, min, max)；上下限可直接设定，也可接线动态给定。',
    inputs: [
      { id: 'u', label: 'u' },
      { id: 'min', label: '下限', optional: true },
      { id: 'max', label: '上限', optional: true },
    ],
    outputs: [{ id: 'y', label: 'y', unit: '输出' }],
    defaultTrigger: trigger(),
    defaultParams: { min: -1, max: 1 },
    fields: [
      { kind: 'number', key: 'min', label: '下限', step: 0.1 },
      { kind: 'number', key: 'max', label: '上限', step: 0.1 },
    ],
    continuous: true,
  },
  {
    type: 'unitDelay',
    label: '单位延迟',
    category: 'math',
    description: '输出上一 tick 的输入，构成 z⁻¹；可在反馈环中作为唯一延迟使用。',
    inputs: [{ id: 'u', label: 'u' }],
    outputs: [{ id: 'y', label: 'y', unit: '延迟' }],
    defaultTrigger: trigger(),
    defaultParams: { initial: 0 },
    fields: [{ kind: 'number', key: 'initial', label: '初值' }],
    continuous: true,
    nodeFields: ['initial'],
  },
  {
    type: 'sinCos',
    label: '正弦 / 余弦',
    category: 'math',
    description: '输入角度 θ，输出 sin θ、cos θ 与归一化到 [0, 2π) 的角度；可选模板 512 点查表。',
    inputs: [{ id: 'theta', label: 'θ', unit: 'rad' }],
    outputs: [
      { id: 'sin', label: 'sin' },
      { id: 'cos', label: 'cos' },
      { id: 'angle', label: 'θ 归一化', unit: 'rad' },
    ],
    defaultTrigger: trigger(),
    defaultParams: { method: 'exact' },
    fields: [
      {
        kind: 'select',
        key: 'method',
        label: '计算方式',
        options: [
          { value: 'exact', label: '精确 sin / cos' },
          { value: 'lut', label: '512 点查表（C 模板）' },
        ],
      },
    ],
    continuous: true,
    nodeFields: ['method'],
  },
  {
    type: 'sqrt',
    label: '开方',
    category: 'math',
    description: 'y = √u；输入为负时输出 0，避免非有限数值。',
    inputs: [{ id: 'u', label: 'u' }],
    outputs: [{ id: 'y', label: 'y', unit: '开方' }],
    defaultTrigger: trigger(),
    defaultParams: {},
    fields: [],
    continuous: true,
  },
  {
    type: 'atan2',
    label: '反正切 atan2',
    category: 'math',
    description: 'θ = atan2(y, x)，输出范围 [-π, π]。',
    inputs: [
      { id: 'y', label: 'y' },
      { id: 'x', label: 'x' },
    ],
    outputs: [{ id: 'theta', label: 'θ', unit: 'rad' }],
    defaultTrigger: trigger(),
    defaultParams: {},
    fields: [],
    continuous: true,
  },
  {
    type: 'abs',
    label: '绝对值',
    category: 'math',
    description: 'y = |u|。',
    inputs: [{ id: 'u', label: 'u' }],
    outputs: [{ id: 'y', label: 'y', unit: '绝对值' }],
    defaultTrigger: trigger(),
    defaultParams: {},
    fields: [],
    continuous: true,
  },
  {
    type: 'min',
    label: '最小值',
    category: 'math',
    description: 'y = min(a, b)。',
    inputs: [
      { id: 'a', label: 'a' },
      { id: 'b', label: 'b' },
    ],
    outputs: [{ id: 'y', label: 'y', unit: '较小值' }],
    defaultTrigger: trigger(),
    defaultParams: {},
    fields: [],
    continuous: true,
  },
  {
    type: 'max',
    label: '最大值',
    category: 'math',
    description: 'y = max(a, b)。',
    inputs: [
      { id: 'a', label: 'a' },
      { id: 'b', label: 'b' },
    ],
    outputs: [{ id: 'y', label: 'y', unit: '较大值' }],
    defaultTrigger: trigger(),
    defaultParams: {},
    fields: [],
    continuous: true,
  },
  {
    type: 'pow',
    label: '幂',
    category: 'math',
    description: 'y = aᵇ；结果非有限时输出 0。',
    inputs: [
      { id: 'a', label: '底数 a' },
      { id: 'b', label: '指数 b' },
    ],
    outputs: [{ id: 'y', label: 'y', unit: '幂' }],
    defaultTrigger: trigger(),
    defaultParams: {},
    fields: [],
    continuous: true,
  },
  {
    type: 'exp',
    label: '指数',
    category: 'math',
    description: 'y = eᵘ；指数上限 709，避免输出溢出。',
    inputs: [{ id: 'u', label: 'u' }],
    outputs: [{ id: 'y', label: 'y', unit: '指数' }],
    defaultTrigger: trigger(),
    defaultParams: {},
    fields: [],
    continuous: true,
  },
  {
    type: 'ln',
    label: '自然对数',
    category: 'math',
    description: 'y = ln(u)；u ≤ 0 时输出 0。',
    inputs: [{ id: 'u', label: 'u' }],
    outputs: [{ id: 'y', label: 'y', unit: '对数' }],
    defaultTrigger: trigger(),
    defaultParams: {},
    fields: [],
    continuous: true,
  },
  {
    type: 'round',
    label: '取整',
    category: 'math',
    description: '按所选方式向下取整、向上取整、四舍五入或截断。',
    inputs: [{ id: 'u', label: 'u' }],
    outputs: [{ id: 'y', label: 'y', unit: '整数' }],
    defaultTrigger: trigger(),
    defaultParams: { mode: 'floor' },
    fields: [
      {
        kind: 'select',
        key: 'mode',
        label: '取整方式',
        options: [
          { value: 'floor', label: '向下取整 floor' },
          { value: 'ceil', label: '向上取整 ceil' },
          { value: 'round', label: '四舍五入 round' },
          { value: 'trunc', label: '截断 trunc' },
        ],
      },
    ],
    continuous: true,
    nodeFields: ['mode'],
  },
  {
    type: 'mod',
    label: '取余',
    category: 'math',
    description: 'y = a mod b，结果与除数同号；b = 0 时输出 0。',
    inputs: [
      { id: 'a', label: 'a' },
      { id: 'b', label: 'b' },
    ],
    outputs: [{ id: 'y', label: 'y', unit: '余数' }],
    defaultTrigger: trigger(),
    defaultParams: {},
    fields: [],
    continuous: true,
  },
  {
    type: 'sign',
    label: '符号',
    category: 'math',
    description: 'u > 0 → 1，u < 0 → -1，u = 0 → 0。',
    inputs: [{ id: 'u', label: 'u' }],
    outputs: [{ id: 'y', label: 'y', unit: '符号' }],
    defaultTrigger: trigger(),
    defaultParams: {},
    fields: [],
    continuous: true,
  },
  {
    type: 'compare',
    label: '比较',
    category: 'logic',
    description: '按所选条件比较 a、b，输出 1 或 0。',
    inputs: [
      { id: 'a', label: 'a' },
      { id: 'b', label: 'b' },
    ],
    outputs: [{ id: 'y', label: 'y', unit: '0 / 1' }],
    defaultTrigger: trigger(),
    defaultParams: { mode: 'gt' },
    fields: [
      {
        kind: 'select',
        key: 'mode',
        label: '条件',
        options: [
          { value: 'gt', label: 'a > b' },
          { value: 'ge', label: 'a ≥ b' },
          { value: 'lt', label: 'a < b' },
          { value: 'le', label: 'a ≤ b' },
          { value: 'eq', label: 'a = b' },
          { value: 'ne', label: 'a ≠ b' },
        ],
      },
    ],
    continuous: true,
    nodeFields: ['mode'],
  },
  {
    type: 'select',
    label: '选择',
    category: 'logic',
    description: 'cond ≥ 0.5 时输出 a，否则输出 b。',
    inputs: [
      { id: 'cond', label: 'cond', kind: 'bool' },
      { id: 'a', label: 'a' },
      { id: 'b', label: 'b' },
    ],
    outputs: [{ id: 'y', label: 'y', unit: '选择' }],
    defaultTrigger: trigger(),
    defaultParams: {},
    fields: [],
    continuous: true,
  },
  {
    type: 'and',
    label: '逻辑与',
    category: 'logic',
    description: 'a、b 均 ≥ 0.5 时输出 1，否则输出 0。',
    inputs: [
      { id: 'a', label: 'a', kind: 'bool' },
      { id: 'b', label: 'b', kind: 'bool' },
    ],
    outputs: [{ id: 'y', label: 'y', unit: '0 / 1' }],
    defaultTrigger: trigger(),
    defaultParams: {},
    fields: [],
    continuous: true,
  },
  {
    type: 'or',
    label: '逻辑或',
    category: 'logic',
    description: 'a、b 任一 ≥ 0.5 时输出 1，否则输出 0。',
    inputs: [
      { id: 'a', label: 'a', kind: 'bool' },
      { id: 'b', label: 'b', kind: 'bool' },
    ],
    outputs: [{ id: 'y', label: 'y', unit: '0 / 1' }],
    defaultTrigger: trigger(),
    defaultParams: {},
    fields: [],
    continuous: true,
  },
  {
    type: 'not',
    label: '逻辑非',
    category: 'logic',
    description: '输入 < 0.5 时输出 1，否则输出 0。',
    inputs: [{ id: 'u', label: 'u', kind: 'bool' }],
    outputs: [{ id: 'y', label: 'y', unit: '0 / 1' }],
    defaultTrigger: trigger(),
    defaultParams: {},
    fields: [],
    continuous: true,
  },
  {
    type: 'xor',
    label: '逻辑异或',
    category: 'logic',
    description: 'a、b 逻辑值不同时输出 1，否则输出 0。',
    inputs: [
      { id: 'a', label: 'a', kind: 'bool' },
      { id: 'b', label: 'b', kind: 'bool' },
    ],
    outputs: [{ id: 'y', label: 'y', unit: '0 / 1' }],
    defaultTrigger: trigger(),
    defaultParams: {},
    fields: [],
    continuous: true,
  },
  {
    type: 'triggerOut',
    label: '触发输出',
    category: 'logic',
    description:
      '把布尔信号转换为触发：上升沿 / 下降沿输出单 tick 脉冲，电平模式在输入为 1 时持续输出。',
    inputs: [{ id: 'u', label: 'u', kind: 'bool' }],
    outputs: [{ id: 'trig', label: 'trig', unit: '触发' }],
    defaultTrigger: trigger(),
    defaultParams: { mode: 'rising' },
    fields: [
      {
        kind: 'select',
        key: 'mode',
        label: '触发形式',
        options: [
          { value: 'rising', label: '上升沿触发' },
          { value: 'falling', label: '下降沿触发' },
          { value: 'level', label: '为 1 时持续触发' },
        ],
      },
    ],
    continuous: true,
    nodeFields: ['mode'],
  },
  {
    type: 'accumulator',
    label: '累加器',
    category: 'math',
    description: 'y += x；reset ≥ 0.5 时先清零再累加。prev 输出本次更新前的值。',
    inputs: [
      { id: 'x', label: 'x' },
      { id: 'reset', label: 'reset', optional: true, kind: 'bool' },
    ],
    outputs: [
      { id: 'y', label: 'y', unit: '累加' },
      { id: 'prev', label: 'prev', unit: '更新前' },
    ],
    defaultTrigger: trigger(),
    defaultParams: { initial: 0 },
    fields: [{ kind: 'number', key: 'initial', label: '初值' }],
    continuous: true,
    nodeFields: ['initial'],
  },
  {
    type: 'sampleHold',
    label: '采样保持',
    category: 'math',
    description: 'enable ≥ 0.5 时 y = u，否则保持上一次输出。',
    inputs: [
      { id: 'u', label: 'u' },
      { id: 'enable', label: 'enable', kind: 'bool' },
    ],
    outputs: [{ id: 'y', label: 'y', unit: '保持' }],
    defaultTrigger: trigger(),
    defaultParams: { initial: 0 },
    fields: [{ kind: 'number', key: 'initial', label: '初值' }],
    continuous: true,
    nodeFields: ['initial'],
  },
  {
    type: 'scope',
    label: '示波器',
    category: 'scope',
    description: '多通道记录与显示，支持触发采样与 CSV 导出。',
    inputs: Array.from({ length: 8 }, (_, index) => ({
      id: `ch${index + 1}`,
      label: `ch${index + 1}`,
      optional: true,
    })),
    outputs: [],
    defaultTrigger: trigger(),
    defaultParams: {
      bufferSize: 100000,
      timeWindow: 0.02,
      triggerMode: 'auto',
      triggerEdge: 'rising',
      triggerLevel: 0,
      triggerSource: '',
      triggerHoldoff: 0,
      triggerPreFraction: 0.3,
    },
    fields: [
      { kind: 'number', key: 'bufferSize', label: '缓冲点数 / 通道', min: 100, step: 1 },
      {
        kind: 'number',
        key: 'timeWindow',
        label: '显示时间窗',
        unit: 's',
        min: 0.0001,
        step: 0.001,
      },
      {
        kind: 'number',
        key: 'triggerHoldoff',
        label: '触发 Holdoff',
        unit: 's',
        min: 0,
        step: 0.001,
        help: '两次有效触发之间的最小时间间隔，0 表示关闭',
      },
      {
        kind: 'number',
        key: 'triggerPreFraction',
        label: '预触发比例',
        min: 0,
        max: 0.99,
        step: 0.05,
        help: '触发点在显示窗口中的位置占比，默认 0.3（30%）',
      },
    ],
  },
  {
    type: 'componentInput',
    label: '组件输入接口',
    category: 'component',
    description: '把组件实例的外部输入引入内部图。仅用于组件内部。',
    hidden: true,
    continuous: true,
    inputs: [{ id: 'in', label: '外部输入' }],
    outputs: [{ id: 'y', label: 'y' }],
    defaultTrigger: trigger(),
    defaultParams: { portId: '' },
    fields: [],
  },
  {
    type: 'componentOutput',
    label: '组件输出接口',
    category: 'component',
    description: '把内部信号引到组件实例的外部输出。仅用于组件内部。',
    hidden: true,
    continuous: true,
    inputs: [{ id: 'u', label: '内部信号' }],
    outputs: [{ id: 'y', label: 'y' }],
    defaultTrigger: trigger(),
    defaultParams: { portId: '' },
    fields: [],
  },
  {
    type: 'componentParam',
    label: '组件参数源',
    category: 'component',
    description: '输出当前组件实例的参数值，可连到内部块。仅用于组件内部。',
    hidden: true,
    continuous: true,
    inputs: [],
    outputs: [{ id: 'v', label: 'v' }],
    defaultTrigger: trigger(),
    defaultParams: { paramId: '' },
    fields: [],
  },
]

const nodeFieldMap: Record<string, string[]> = {
  constant: ['value'],
  compare: ['mode'],
  round: ['mode'],
  sinCos: ['method'],
  accumulator: ['initial'],
  sampleHold: ['initial'],
  unitDelay: ['initial'],
  function: ['waveform', 'softStart'],
  pOnly: ['kp'],
  pi: ['kp', 'ki'],
  pd: ['kp', 'kd', 'tf'],
  pid: ['kp', 'ki', 'kd', 'tf'],
  pr: ['kp', 'kr', 'f0'],
  qpr: ['kp', 'kr', 'f0', 'wc'],
  gain: ['k'],
  integrator: ['initial'],
  scope: ['timeWindow'],
}

/** 旧工程中部分输入的直接设定值存在 params 里；统一到 inputValues 后仍兼容读取。 */
const inputParamMapMap: Record<string, Record<string, string>> = {
  function: {
    amplitude: 'amplitude',
    frequency: 'frequency',
    phase: 'phase',
    offset: 'offset',
  },
  saturation: { min: 'min', max: 'max' },
}

for (const definition of blockDefinitions) {
  definition.nodeFields = nodeFieldMap[definition.type] ?? []
  definition.inputParamMap = inputParamMapMap[definition.type] ?? {}
}

/**
 * 兼容旧工程：把映射在 params 里的输入直接值迁移到统一的 inputValues。
 * 仅迁移有限数值的旧参数，组件参数绑定 `{ $param }` 保留原样。
 */
export function migrateLegacyInputParams(block: {
  type: string
  params: Record<string, unknown>
  inputValues?: Record<string, number>
}): void {
  const definition = getBlockDefinition(block.type)
  const mapping = definition?.inputParamMap
  if (!mapping) {
    return
  }
  let changed = false
  let next = block.inputValues ? { ...block.inputValues } : undefined
  for (const [portId, paramKey] of Object.entries(mapping)) {
    const raw = block.params[paramKey]
    if (typeof raw !== 'number' || !Number.isFinite(raw)) {
      continue
    }
    if (!next || !Object.prototype.hasOwnProperty.call(next, portId)) {
      next = { ...(next ?? {}), [portId]: raw }
    }
    delete block.params[paramKey]
    changed = true
  }
  if (changed && next && Object.keys(next).length > 0) {
    block.inputValues = next
  }
}

const definitionMap = new Map(blockDefinitions.map((definition) => [definition.type, definition]))

export function getBlockDefinition(type: string): BlockDefinition | undefined {
  return definitionMap.get(type)
}

export function getBlockCategory(id: BlockCategoryId): BlockCategory {
  const category = blockCategories.find((entry) => entry.id === id)
  return category ?? blockCategories[0]
}

export function resolveParams(
  definition: BlockDefinition,
  params: Record<string, unknown>,
): Record<string, unknown> {
  return { ...structuredClone(definition.defaultParams), ...params }
}
