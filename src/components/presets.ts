import type {
  BlockInstance,
  ComponentDefinition,
  ComponentParam,
  Connection,
} from '../schema/project'

const trigger = () => ({ period: 1, offset: 0, priority: 0 })

function block(
  id: string,
  type: string,
  name: string,
  x: number,
  y: number,
  params: Record<string, unknown>,
): BlockInstance {
  return { id, type, name, position: { x, y }, params, trigger: trigger() }
}

function input(id: string, portId: string, x = 0, y = 100): BlockInstance {
  return block(id, 'componentInput', `输入 ${portId}`, x, y, { portId })
}

function output(id: string, portId: string, x = 600, y = 100): BlockInstance {
  return block(id, 'componentOutput', `输出 ${portId}`, x, y, { portId })
}

function link(id: string, from: [string, string], to: [string, string]): Connection {
  return {
    id,
    from: { blockId: from[0], port: from[1] },
    to: { blockId: to[0], port: to[1] },
  }
}

function base(
  id: string,
  name: string,
  description: string,
  params: ComponentParam[],
  blocks: BlockInstance[],
  connections: Connection[],
  inputs: ComponentDefinition['inputs'],
  outputs: ComponentDefinition['outputs'],
): ComponentDefinition {
  return { id, name, description, params, blocks, connections, inputs, outputs }
}

function numberParam(
  id: string,
  label: string,
  defaultValue: number,
  unit?: string,
  step = 0.01,
): ComponentParam {
  return { id, label, kind: 'number', defaultValue, unit, step }
}

const firstOrder = base(
  'builtin.first-order',
  '一阶惯性环节',
  '标准一阶惯性环节，时间常数 τ、增益 K 可调。',
  [
    numberParam('K', '增益 K', 1, undefined, 0.1),
    numberParam('tau', '时间常数 τ', 0.01, 's', 0.001),
  ],
  [
    input('in', 'in1'),
    block('plant', 'firstOrder', '一阶惯性', 220, 100, {
      k: { $param: 'K' },
      tau: { $param: 'tau' },
    }),
    output('out', 'out1', 480, 100),
  ],
  [link('c1', ['in', 'y'], ['plant', 'u']), link('c2', ['plant', 'y'], ['out', 'u'])],
  [{ id: 'in1', label: 'u' }],
  [{ id: 'out1', label: 'y' }],
)

const lowPass = base(
  'builtin.low-pass',
  '一阶低通滤波器（τ）',
  '单位增益一阶低通，使用时间常数 τ 设定截止特性。',
  [numberParam('tau', '时间常数 τ', 0.01, 's', 0.001)],
  [
    input('in', 'in1'),
    block('plant', 'firstOrder', '一阶低通', 220, 100, {
      k: 1,
      tau: { $param: 'tau' },
    }),
    output('out', 'out1', 480, 100),
  ],
  [link('c1', ['in', 'y'], ['plant', 'u']), link('c2', ['plant', 'y'], ['out', 'u'])],
  [{ id: 'in1', label: 'u' }],
  [{ id: 'out1', label: 'y' }],
)

const secondOrder = base(
  'builtin.second-order',
  '二阶系统',
  '标准二阶低通对象，同时输出位置与速度，便于 PID 调参。',
  [
    numberParam('wn', '自然频率 ωn', 62.83, 'rad/s', 1),
    numberParam('zeta', '阻尼比 ζ', 0.707, undefined, 0.01),
    numberParam('K', '增益 K', 1, undefined, 0.1),
  ],
  [
    input('in', 'in1'),
    block('plant', 'secondOrder', '二阶对象', 220, 100, {
      wn: { $param: 'wn' },
      zeta: { $param: 'zeta' },
      k: { $param: 'K' },
    }),
    output('outY', 'out1', 480, 80),
    output('outV', 'out2', 480, 210),
  ],
  [
    link('c1', ['in', 'y'], ['plant', 'u']),
    link('c2', ['plant', 'y'], ['outY', 'u']),
    link('c3', ['plant', 'v'], ['outV', 'u']),
  ],
  [{ id: 'in1', label: 'u' }],
  [
    { id: 'out1', label: 'y' },
    { id: 'out2', label: 'v' },
  ],
)

const underdamped = base(
  'builtin.second-order-underdamped',
  '二阶欠阻尼对象',
  'ωn=10、ζ=0.1 的欠阻尼对象，适合练习 PID 超调与调节时间。',
  [
    numberParam('wn', '自然频率 ωn', 10, 'rad/s', 0.5),
    numberParam('zeta', '阻尼比 ζ', 0.1, undefined, 0.01),
    numberParam('K', '增益 K', 1, undefined, 0.1),
  ],
  [
    input('in', 'in1'),
    block('plant', 'secondOrder', '欠阻尼对象', 220, 100, {
      wn: { $param: 'wn' },
      zeta: { $param: 'zeta' },
      k: { $param: 'K' },
    }),
    output('out', 'out1', 480, 100),
  ],
  [link('c1', ['in', 'y'], ['plant', 'u']), link('c2', ['plant', 'y'], ['out', 'u'])],
  [{ id: 'in1', label: 'u' }],
  [{ id: 'out1', label: 'y' }],
)

const lc = base(
  'builtin.lc',
  'LC 滤波器',
  'LC 低通被控对象，输出电容电压与电感电流。',
  [
    numberParam('L', '电感 L', 0.002, 'H', 0.0001),
    numberParam('C', '电容 C', 0.00001, 'F', 0.000001),
    numberParam('R', '负载 R', 12, 'Ω', 0.1),
  ],
  [
    input('in', 'in1'),
    block('plant', 'lc', 'LC 对象', 220, 100, {
      l: { $param: 'L' },
      c: { $param: 'C' },
      r: { $param: 'R' },
    }),
    output('outU', 'out1', 480, 80),
    output('outI', 'out2', 480, 210),
  ],
  [
    link('c1', ['in', 'y'], ['plant', 'u']),
    link('c2', ['plant', 'y'], ['outU', 'u']),
    link('c3', ['plant', 'i'], ['outI', 'u']),
  ],
  [{ id: 'in1', label: 'u' }],
  [
    { id: 'out1', label: 'u_c' },
    { id: 'out2', label: 'i_L' },
  ],
)

const buckFilter = base(
  'builtin.buck-filter',
  'Buck 输出滤波器',
  '占空比输入经 Vin 增益后进入 LC，输出电容电压与电感电流。',
  [
    numberParam('Vin', '输入电压 Vin', 24, 'V', 1),
    numberParam('L', '电感 L', 0.0001, 'H', 0.00001),
    numberParam('C', '电容 C', 0.00047, 'F', 0.00001),
    numberParam('R', '负载 R', 2, 'Ω', 0.1),
  ],
  [
    input('in', 'in1'),
    block('gain', 'gain', 'Vin', 180, 100, { k: { $param: 'Vin' } }),
    block('plant', 'lc', 'Buck LC', 380, 100, {
      l: { $param: 'L' },
      c: { $param: 'C' },
      r: { $param: 'R' },
    }),
    output('outU', 'out1', 640, 80),
    output('outI', 'out2', 640, 210),
  ],
  [
    link('c1', ['in', 'y'], ['gain', 'u']),
    link('c2', ['gain', 'y'], ['plant', 'u']),
    link('c3', ['plant', 'y'], ['outU', 'u']),
    link('c4', ['plant', 'i'], ['outI', 'u']),
  ],
  [{ id: 'in1', label: '占空比 d' }],
  [
    { id: 'out1', label: 'u_o' },
    { id: 'out2', label: 'i_L' },
  ],
)

const dcMotor = base(
  'builtin.dc-motor',
  '直流电机',
  '电枢与机械二状态模型，输出转速和电枢电流。',
  [
    numberParam('R', '电枢电阻 R', 1, 'Ω', 0.1),
    numberParam('L', '电枢电感 L', 0.001, 'H', 0.0001),
    numberParam('Ke', '反电动势 Ke', 0.01, 'V·s/rad', 0.001),
    numberParam('Kt', '转矩常数 Kt', 0.01, 'N·m/A', 0.001),
    numberParam('J', '转动惯量 J', 0.0001, 'kg·m²', 0.00001),
    numberParam('B', '粘性阻尼 B', 0.00001, 'N·m·s/rad', 0.00001),
  ],
  [
    input('in', 'in1'),
    block('motor', 'dcMotor', '直流电机', 240, 100, {
      r: { $param: 'R' },
      l: { $param: 'L' },
      ke: { $param: 'Ke' },
      kt: { $param: 'Kt' },
      j: { $param: 'J' },
      b: { $param: 'B' },
    }),
    output('outSpeed', 'out1', 520, 80),
    output('outCurrent', 'out2', 520, 210),
  ],
  [
    link('c1', ['in', 'y'], ['motor', 'u']),
    link('c2', ['motor', 'speed'], ['outSpeed', 'u']),
    link('c3', ['motor', 'current'], ['outCurrent', 'u']),
  ],
  [{ id: 'in1', label: '电枢电压 u' }],
  [
    { id: 'out1', label: '转速 ω' },
    { id: 'out2', label: '电流 i' },
  ],
)

const stateSpace = base(
  'builtin.state-space',
  '状态空间（自定义 A/B/C/D）',
  'SISO 状态空间对象，矩阵参数可在实例上编辑。',
  [
    {
      id: 'A',
      label: '矩阵 A',
      kind: 'json',
      defaultValue: [
        [0, 1],
        [-100, -2],
      ],
    },
    { id: 'B', label: '向量 B', kind: 'json', defaultValue: [0, 100] },
    { id: 'C', label: '向量 C', kind: 'json', defaultValue: [1, 0] },
    numberParam('D', '直通 D', 0),
  ],
  [
    input('in', 'in1'),
    block('plant', 'stateSpace', '状态空间', 220, 100, {
      a: { $param: 'A' },
      b: { $param: 'B' },
      c: { $param: 'C' },
      d: { $param: 'D' },
    }),
    output('out', 'out1', 500, 100),
  ],
  [link('c1', ['in', 'y'], ['plant', 'u']), link('c2', ['plant', 'y'], ['out', 'u'])],
  [{ id: 'in1', label: 'u' }],
  [{ id: 'out1', label: 'y' }],
)

const doubleIntegrator = base(
  'builtin.double-integrator',
  '双积分器',
  '两个串联积分器，输出位置与速度，可调输入增益 K。',
  [numberParam('K', '输入增益 K', 1, undefined, 0.1)],
  [
    input('in', 'in1'),
    block('gain', 'gain', '输入增益', 160, 100, { k: { $param: 'K' } }),
    block('i1', 'integrator', '速度积分', 330, 210, { initial: 0 }),
    block('i2', 'integrator', '位置积分', 500, 100, { initial: 0 }),
    output('outY', 'out1', 680, 80),
    output('outV', 'out2', 680, 210),
  ],
  [
    link('c1', ['in', 'y'], ['gain', 'u']),
    link('c2', ['gain', 'y'], ['i1', 'u']),
    link('c3', ['i1', 'y'], ['i2', 'u']),
    link('c4', ['i2', 'y'], ['outY', 'u']),
    link('c5', ['i1', 'y'], ['outV', 'u']),
  ],
  [{ id: 'in1', label: 'u' }],
  [
    { id: 'out1', label: '位置' },
    { id: 'out2', label: '速度' },
  ],
)

export const builtinComponents: ComponentDefinition[] = [
  firstOrder,
  lowPass,
  secondOrder,
  underdamped,
  lc,
  buckFilter,
  dcMotor,
  stateSpace,
  doubleIntegrator,
]
