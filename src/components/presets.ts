import type {
  BlockInstance,
  ComponentDefinition,
  ComponentParam,
  Connection,
} from '../schema/project'
import { diansaiComponents } from './diansai'

const trigger = () => ({ period: 1, offset: 0, priority: 0 })

function block(
  id: string,
  type: string,
  name: string,
  x: number,
  y: number,
  params: Record<string, unknown> = {},
): BlockInstance {
  return { id, type, name, position: { x, y }, params, trigger: trigger() }
}

function input(id: string, portId: string, x = 0, y = 100): BlockInstance {
  return block(id, 'componentInput', `输入 ${portId}`, x, y, { portId })
}

function output(id: string, portId: string, x = 760, y = 100): BlockInstance {
  return block(id, 'componentOutput', `输出 ${portId}`, x, y, { portId })
}

function paramSource(id: string, paramId: string, x: number, y: number): BlockInstance {
  return block(id, 'componentParam', `参数 ${paramId}`, x, y, { paramId })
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
  return {
    id,
    name,
    description,
    libraryId: 'builtin',
    libraryName: '内置组件',
    params,
    blocks,
    connections,
    inputs,
    outputs,
  }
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

function firstOrder(
  id: string,
  name: string,
  description: string,
  defaults: { K: number; tau: number },
): ComponentDefinition {
  return base(
    id,
    name,
    description,
    [
      numberParam('K', '增益 K', defaults.K, undefined, 0.1),
      numberParam('tau', '时间常数 τ', defaults.tau, 's', 0.001),
    ],
    [
      input('in', 'in1'),
      block('gain', 'gain', '增益 K', 180, 80, { k: { $param: 'K' } }),
      block('sum', 'sum', '误差', 360, 150, { signs: [1, -1, 0, 0] }),
      paramSource('pTau', 'tau', 360, 320),
      block('div', 'divide', '除以 τ', 540, 150),
      block('int', 'integrator', '积分', 700, 150, { initial: 0 }),
      output('out', 'out1', 880, 150),
    ],
    [
      link('c1', ['in', 'y'], ['gain', 'u']),
      link('c2', ['gain', 'y'], ['sum', 'a']),
      link('c3', ['int', 'y'], ['sum', 'b']),
      link('c4', ['sum', 'y'], ['div', 'a']),
      link('c5', ['pTau', 'v'], ['div', 'b']),
      link('c6', ['div', 'y'], ['int', 'u']),
      link('c7', ['int', 'y'], ['out', 'u']),
    ],
    [{ id: 'in1', label: 'u' }],
    [{ id: 'out1', label: 'y' }],
  )
}

function secondOrder(
  id: string,
  name: string,
  description: string,
  defaults: { wn: number; zeta: number; K: number },
): ComponentDefinition {
  return base(
    id,
    name,
    description,
    [
      numberParam('wn', '自然频率 ωn', defaults.wn, 'rad/s', 1),
      numberParam('zeta', '阻尼比 ζ', defaults.zeta, undefined, 0.01),
      numberParam('K', '增益 K', defaults.K, undefined, 0.1),
    ],
    [
      input('in', 'in1'),
      paramSource('pWn', 'wn', 160, 360),
      paramSource('pZeta', 'zeta', 160, 470),
      paramSource('pK', 'K', 160, 580),
      block('mulWn2', 'multiply', 'ωn²', 340, 360),
      block('mulZetaWn', 'multiply', 'ζ·ωn', 340, 470),
      block('gain2', 'gain', '×2', 500, 470, { k: 2 }),
      block('mulKWn2', 'multiply', 'K·ωn²', 500, 580),
      block('termU', 'multiply', '输入项', 680, 580),
      block('termV', 'multiply', '速度项', 680, 470),
      block('termX', 'multiply', '位置项', 680, 360),
      block('sum', 'sum', '加速度求和', 860, 470, { signs: [1, -1, -1, 0] }),
      block('intX2', 'integrator', '速度积分', 1020, 470, { initial: 0 }),
      block('intX1', 'integrator', '位置积分', 1180, 470, { initial: 0 }),
      output('outX1', 'out1', 1360, 420),
      output('outX2', 'out2', 1360, 540),
    ],
    [
      link('c1', ['pWn', 'v'], ['mulWn2', 'a']),
      link('c2', ['pWn', 'v'], ['mulWn2', 'b']),
      link('c3', ['pWn', 'v'], ['mulZetaWn', 'b']),
      link('c4', ['pZeta', 'v'], ['mulZetaWn', 'a']),
      link('c5', ['mulZetaWn', 'y'], ['gain2', 'u']),
      link('c6', ['pK', 'v'], ['mulKWn2', 'a']),
      link('c7', ['mulWn2', 'y'], ['mulKWn2', 'b']),
      link('c8', ['in', 'y'], ['termU', 'a']),
      link('c9', ['mulKWn2', 'y'], ['termU', 'b']),
      link('c10', ['intX2', 'y'], ['termV', 'a']),
      link('c11', ['gain2', 'y'], ['termV', 'b']),
      link('c12', ['intX1', 'y'], ['termX', 'a']),
      link('c13', ['mulWn2', 'y'], ['termX', 'b']),
      link('c14', ['termU', 'y'], ['sum', 'a']),
      link('c15', ['termV', 'y'], ['sum', 'b']),
      link('c16', ['termX', 'y'], ['sum', 'c']),
      link('c17', ['sum', 'y'], ['intX2', 'u']),
      link('c18', ['intX2', 'y'], ['intX1', 'u']),
      link('c19', ['intX1', 'y'], ['outX1', 'u']),
      link('c20', ['intX2', 'y'], ['outX2', 'u']),
    ],
    [{ id: 'in1', label: 'u' }],
    [
      { id: 'out1', label: 'y' },
      { id: 'out2', label: 'v' },
    ],
  )
}

function lcFilter(
  id: string,
  name: string,
  description: string,
  defaults: { L: number; C: number; R: number },
): ComponentDefinition {
  return base(
    id,
    name,
    description,
    [
      numberParam('L', '电感 L', defaults.L, 'H', 0.0001),
      numberParam('C', '电容 C', defaults.C, 'F', 0.000001),
      numberParam('R', '负载 R', defaults.R, 'Ω', 0.1),
    ],
    [
      input('in', 'in1'),
      block('sumU', 'sum', 'u − u_c', 200, 100, { signs: [1, -1, 0, 0] }),
      paramSource('pL', 'L', 200, 280),
      block('divL', 'divide', '÷L', 380, 100),
      block('intI', 'integrator', '电感电流', 540, 100, { initial: 0 }),
      block('divR', 'divide', 'u_c÷R', 380, 280),
      paramSource('pR', 'R', 200, 390),
      block('sumI', 'sum', 'i_L − u_c/R', 540, 280, { signs: [1, -1, 0, 0] }),
      paramSource('pC', 'C', 540, 470),
      block('divC', 'divide', '÷C', 700, 280),
      block('intV', 'integrator', '电容电压', 860, 280, { initial: 0 }),
      output('outU', 'out1', 1040, 220),
      output('outI', 'out2', 1040, 360),
    ],
    [
      link('c1', ['in', 'y'], ['sumU', 'a']),
      link('c2', ['intV', 'y'], ['sumU', 'b']),
      link('c3', ['sumU', 'y'], ['divL', 'a']),
      link('c4', ['pL', 'v'], ['divL', 'b']),
      link('c5', ['divL', 'y'], ['intI', 'u']),
      link('c6', ['intV', 'y'], ['divR', 'a']),
      link('c7', ['pR', 'v'], ['divR', 'b']),
      link('c8', ['intI', 'y'], ['sumI', 'a']),
      link('c9', ['divR', 'y'], ['sumI', 'b']),
      link('c10', ['sumI', 'y'], ['divC', 'a']),
      link('c11', ['pC', 'v'], ['divC', 'b']),
      link('c12', ['divC', 'y'], ['intV', 'u']),
      link('c13', ['intV', 'y'], ['outU', 'u']),
      link('c14', ['intI', 'y'], ['outI', 'u']),
    ],
    [{ id: 'in1', label: 'u' }],
    [
      { id: 'out1', label: 'u_c' },
      { id: 'out2', label: 'i_L' },
    ],
  )
}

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
    block('gain', 'gain', 'Vin', 160, 80, { k: { $param: 'Vin' } }),
    block('sumU', 'sum', 'u − u_c', 320, 100, { signs: [1, -1, 0, 0] }),
    paramSource('pL', 'L', 320, 280),
    block('divL', 'divide', '÷L', 500, 100),
    block('intI', 'integrator', '电感电流', 660, 100, { initial: 0 }),
    block('divR', 'divide', 'u_c÷R', 500, 280),
    paramSource('pR', 'R', 320, 390),
    block('sumI', 'sum', 'i_L − u_c/R', 660, 280, { signs: [1, -1, 0, 0] }),
    paramSource('pC', 'C', 660, 470),
    block('divC', 'divide', '÷C', 820, 280),
    block('intV', 'integrator', '电容电压', 980, 280, { initial: 0 }),
    output('outU', 'out1', 1160, 220),
    output('outI', 'out2', 1160, 360),
  ],
  [
    link('c1', ['in', 'y'], ['gain', 'u']),
    link('c2', ['gain', 'y'], ['sumU', 'a']),
    link('c3', ['intV', 'y'], ['sumU', 'b']),
    link('c4', ['sumU', 'y'], ['divL', 'a']),
    link('c5', ['pL', 'v'], ['divL', 'b']),
    link('c6', ['divL', 'y'], ['intI', 'u']),
    link('c7', ['intV', 'y'], ['divR', 'a']),
    link('c8', ['pR', 'v'], ['divR', 'b']),
    link('c9', ['intI', 'y'], ['sumI', 'a']),
    link('c10', ['divR', 'y'], ['sumI', 'b']),
    link('c11', ['sumI', 'y'], ['divC', 'a']),
    link('c12', ['pC', 'v'], ['divC', 'b']),
    link('c13', ['divC', 'y'], ['intV', 'u']),
    link('c14', ['intV', 'y'], ['outU', 'u']),
    link('c15', ['intI', 'y'], ['outI', 'u']),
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
  '电枢与机械方程由积分器、乘法器、除法器搭建，输出转速和电枢电流。',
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
    paramSource('pR', 'R', 160, 520),
    paramSource('pKe', 'Ke', 160, 620),
    block('mulRi', 'multiply', 'R·i', 340, 520),
    block('mulKeW', 'multiply', 'Ke·ω', 340, 620),
    block('sumV', 'sum', 'u − Ri − Keω', 520, 520, { signs: [1, -1, -1, 0] }),
    paramSource('pL', 'L', 520, 700),
    block('divL', 'divide', '÷L', 700, 520),
    block('intI', 'integrator', '电流积分', 860, 520, { initial: 0 }),
    paramSource('pKt', 'Kt', 520, 780),
    paramSource('pB', 'B', 520, 860),
    block('mulKtI', 'multiply', 'Kt·i', 700, 780),
    block('mulBW', 'multiply', 'B·ω', 700, 860),
    block('sumT', 'sum', 'Kt·i − Bω', 880, 780, { signs: [1, -1, 0, 0] }),
    paramSource('pJ', 'J', 880, 940),
    block('divJ', 'divide', '÷J', 1040, 780),
    block('intW', 'integrator', '速度积分', 1200, 780, { initial: 0 }),
    output('outSpeed', 'out1', 1380, 700),
    output('outCurrent', 'out2', 1380, 840),
  ],
  [
    link('c1', ['in', 'y'], ['sumV', 'a']),
    link('c2', ['pR', 'v'], ['mulRi', 'a']),
    link('c3', ['intI', 'y'], ['mulRi', 'b']),
    link('c4', ['mulRi', 'y'], ['sumV', 'b']),
    link('c5', ['pKe', 'v'], ['mulKeW', 'a']),
    link('c6', ['intW', 'y'], ['mulKeW', 'b']),
    link('c7', ['mulKeW', 'y'], ['sumV', 'c']),
    link('c8', ['sumV', 'y'], ['divL', 'a']),
    link('c9', ['pL', 'v'], ['divL', 'b']),
    link('c10', ['divL', 'y'], ['intI', 'u']),
    link('c11', ['pKt', 'v'], ['mulKtI', 'a']),
    link('c12', ['intI', 'y'], ['mulKtI', 'b']),
    link('c13', ['mulKtI', 'y'], ['sumT', 'a']),
    link('c14', ['pB', 'v'], ['mulBW', 'a']),
    link('c15', ['intW', 'y'], ['mulBW', 'b']),
    link('c16', ['mulBW', 'y'], ['sumT', 'b']),
    link('c17', ['sumT', 'y'], ['divJ', 'a']),
    link('c18', ['pJ', 'v'], ['divJ', 'b']),
    link('c19', ['divJ', 'y'], ['intW', 'u']),
    link('c20', ['intW', 'y'], ['outSpeed', 'u']),
    link('c21', ['intI', 'y'], ['outCurrent', 'u']),
  ],
  [{ id: 'in1', label: '电枢电压 u' }],
  [
    { id: 'out1', label: '转速 ω' },
    { id: 'out2', label: '电流 i' },
  ],
)

const stateSpace2x2 = base(
  'builtin.state-space',
  '二阶状态空间（2×2）',
  '用积分器、增益与求和搭建的 2×2 SISO 状态空间，参数 A/B/C/D 可编辑。',
  [
    numberParam('a11', 'A11', 0),
    numberParam('a12', 'A12', 1),
    numberParam('a21', 'A21', -100),
    numberParam('a22', 'A22', -2),
    numberParam('b1', 'B1', 0),
    numberParam('b2', 'B2', 100),
    numberParam('c1', 'C1', 1),
    numberParam('c2', 'C2', 0),
    numberParam('d', 'D', 0),
  ],
  [
    input('in', 'in1'),
    block('gA11', 'gain', 'A11·x1', 180, 80, { k: { $param: 'a11' } }),
    block('gA12', 'gain', 'A12·x2', 180, 180, { k: { $param: 'a12' } }),
    block('gB1', 'gain', 'B1·u', 180, 280, { k: { $param: 'b1' } }),
    block('sum1', 'sum', 'x1 导数', 360, 170, { signs: [1, 1, 1, 0] }),
    block('intX1', 'integrator', 'x1', 520, 80, { initial: 0 }),
    block('gA21', 'gain', 'A21·x1', 360, 380, { k: { $param: 'a21' } }),
    block('gA22', 'gain', 'A22·x2', 360, 480, { k: { $param: 'a22' } }),
    block('gB2', 'gain', 'B2·u', 360, 580, { k: { $param: 'b2' } }),
    block('sum2', 'sum', 'x2 导数', 540, 470, { signs: [1, 1, 1, 0] }),
    block('intX2', 'integrator', 'x2', 700, 470, { initial: 0 }),
    block('gC1', 'gain', 'C1·x1', 700, 620, { k: { $param: 'c1' } }),
    block('gC2', 'gain', 'C2·x2', 700, 720, { k: { $param: 'c2' } }),
    block('gD', 'gain', 'D·u', 700, 820, { k: { $param: 'd' } }),
    block('sumY', 'sum', 'y', 880, 720, { signs: [1, 1, 1, 0] }),
    output('out', 'out1', 1060, 720),
  ],
  [
    link('c1', ['intX1', 'y'], ['gA11', 'u']),
    link('c2', ['intX2', 'y'], ['gA12', 'u']),
    link('c3', ['in', 'y'], ['gB1', 'u']),
    link('c4', ['gA11', 'y'], ['sum1', 'a']),
    link('c5', ['gA12', 'y'], ['sum1', 'b']),
    link('c6', ['gB1', 'y'], ['sum1', 'c']),
    link('c7', ['sum1', 'y'], ['intX1', 'u']),
    link('c8', ['intX1', 'y'], ['gA21', 'u']),
    link('c9', ['intX2', 'y'], ['gA22', 'u']),
    link('c10', ['in', 'y'], ['gB2', 'u']),
    link('c11', ['gA21', 'y'], ['sum2', 'a']),
    link('c12', ['gA22', 'y'], ['sum2', 'b']),
    link('c13', ['gB2', 'y'], ['sum2', 'c']),
    link('c14', ['sum2', 'y'], ['intX2', 'u']),
    link('c15', ['intX1', 'y'], ['gC1', 'u']),
    link('c16', ['intX2', 'y'], ['gC2', 'u']),
    link('c17', ['in', 'y'], ['gD', 'u']),
    link('c18', ['gC1', 'y'], ['sumY', 'a']),
    link('c19', ['gC2', 'y'], ['sumY', 'b']),
    link('c20', ['gD', 'y'], ['sumY', 'c']),
    link('c21', ['sumY', 'y'], ['out', 'u']),
  ],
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
  firstOrder(
    'builtin.first-order',
    '一阶惯性环节',
    '由增益、除法、求和与积分器搭建：τ·dy/dt + y = K·u。',
    {
      K: 1,
      tau: 0.01,
    },
  ),
  firstOrder(
    'builtin.low-pass',
    '一阶低通滤波器（τ）',
    '单位增益一阶低通，使用时间常数 τ 设定截止特性。',
    {
      K: 1,
      tau: 0.01,
    },
  ),
  secondOrder(
    'builtin.second-order',
    '二阶系统',
    '标准二阶低通对象，同时输出位置与速度，便于 PID 调参。',
    {
      wn: 62.83,
      zeta: 0.707,
      K: 1,
    },
  ),
  secondOrder(
    'builtin.second-order-underdamped',
    '二阶欠阻尼对象',
    'ωn=10、ζ=0.1 的欠阻尼对象，适合练习 PID 超调与调节时间。',
    {
      wn: 10,
      zeta: 0.1,
      K: 1,
    },
  ),
  lcFilter(
    'builtin.lc',
    'LC 滤波器',
    '由积分器、求和与除法搭建的 LC 对象，输出电容电压与电感电流。',
    {
      L: 0.002,
      C: 0.00001,
      R: 12,
    },
  ),
  buckFilter,
  dcMotor,
  stateSpace2x2,
  doubleIntegrator,
  ...diansaiComponents,
]
