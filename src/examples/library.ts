import type { BlockInstance, Connection, Project } from '../schema/project'
import { builtinComponents } from '../components/presets'
import { createVcmExample } from './vcmProject'

export interface ExampleProject {
  id: string
  name: string
  description: string
  create: () => Project
}

function trigger() {
  return { period: 1, offset: 0, priority: 0 }
}

function block(
  id: string,
  type: string,
  name: string,
  x: number,
  y: number,
  params: Record<string, unknown>,
  period = 1,
): BlockInstance {
  return {
    id,
    type,
    name,
    position: { x, y },
    params,
    trigger: { ...trigger(), period },
  }
}

function link(id: string, from: [string, string], to: [string, string]): Connection {
  return {
    id,
    from: { blockId: from[0], port: from[1] },
    to: { blockId: to[0], port: to[1] },
  }
}

/** 示例中的控制器统一使用组件库里的控制器组件。 */
function controller(
  id: string,
  componentId: string,
  name: string,
  x: number,
  y: number,
  params: Record<string, unknown>,
): BlockInstance {
  return block(id, 'component', name, x, y, { componentId, ...params })
}

const builtinById = new Map(builtinComponents.map((component) => [component.id, component]))

function project(
  name: string,
  blocks: BlockInstance[],
  connections: Connection[],
  componentIds: string[] = [],
): Project {
  const now = new Date().toISOString()
  return {
    version: 1,
    meta: { name, createdAt: now, updatedAt: now },
    global: { tickRate: 20000, mode: 'realtime' },
    blocks,
    connections,
    components: [...new Set(componentIds)].map((id) =>
      structuredClone(builtinById.get(id) as (typeof builtinComponents)[number]),
    ),
  }
}

function createBuckVoltageExample(): Project {
  return project(
    'Buck 恒压变换器',
    [
      block('ref', 'function', '12V 阶跃参考', 0, 160, {
        waveform: 'step',
        amplitude: 12,
        frequency: 50,
        offset: 0,
        startTime: 0,
        softStart: 0,
      }),
      controller('pi', 'builtin.diansai-pi', '电压环 PI', 260, 60, {
        kp: 0.005,
        ki: 0.0001,
        out_min: 0,
        out_max: 0.95,
        initial_output: 0,
      }),
      block('vin', 'gain', '输入电压 Vin', 520, 160, { k: 24 }),
      block('lc', 'component', 'Buck LC 滤波', 780, 160, {
        componentId: 'builtin.lc',
        L: 0.0001,
        C: 0.00047,
        R: 2,
      }),
      block('scope', 'scope', '输出电压 / 占空比', 1040, 40, {
        bufferSize: 30000,
        timeWindow: 0.01,
      }),
    ],
    [
      link('c1', ['ref', 'y'], ['pi', 'r']),
      link('c2', ['lc', 'out1'], ['pi', 'y']),
      link('c3', ['pi', 'u'], ['vin', 'u']),
      link('c4', ['vin', 'y'], ['lc', 'in1']),
      link('c5', ['ref', 'y'], ['scope', 'ch1']),
      link('c6', ['lc', 'out1'], ['scope', 'ch2']),
      link('c7', ['pi', 'u'], ['scope', 'ch3']),
    ],
    ['builtin.lc', 'builtin.diansai-pi'],
  )
}

function createBuckCurrentExample(): Project {
  return project(
    'Buck 恒流电子负载',
    [
      block('ref', 'function', '2A 阶跃参考', 0, 160, {
        waveform: 'step',
        amplitude: 2,
        frequency: 50,
        offset: 0,
        startTime: 0,
        softStart: 0,
      }),
      controller('pi', 'builtin.diansai-pi', '电流环 PI', 260, 60, {
        kp: 0.02,
        ki: 0.0001,
        out_min: 0,
        out_max: 0.95,
        initial_output: 0,
      }),
      block('vin', 'gain', '输入电压 Vin', 520, 160, { k: 24 }),
      block('lc', 'component', 'Buck LC 滤波', 780, 160, {
        componentId: 'builtin.lc',
        L: 0.0001,
        C: 0.00047,
        R: 2,
      }),
      block('scope', 'scope', '电流 / 占空比', 1040, 40, {
        bufferSize: 30000,
        timeWindow: 0.01,
      }),
    ],
    [
      link('c1', ['ref', 'y'], ['pi', 'r']),
      link('c2', ['lc', 'out2'], ['pi', 'y']),
      link('c3', ['pi', 'u'], ['vin', 'u']),
      link('c4', ['vin', 'y'], ['lc', 'in1']),
      link('c5', ['ref', 'y'], ['scope', 'ch1']),
      link('c6', ['lc', 'out2'], ['scope', 'ch2']),
      link('c7', ['pi', 'u'], ['scope', 'ch3']),
    ],
    ['builtin.lc', 'builtin.diansai-pi'],
  )
}

function createMotorSpeedExample(): Project {
  return project(
    '直流电机调速',
    [
      block('ref', 'function', '100 rad/s 阶跃', 0, 160, {
        waveform: 'step',
        amplitude: 100,
        frequency: 50,
        offset: 0,
        startTime: 0,
        softStart: 0,
      }),
      controller('pi', 'builtin.diansai-pi', '速度环 PI', 260, 60, {
        kp: 0.2,
        ki: 0.0005,
        out_min: -24,
        out_max: 24,
        initial_output: 0,
      }),
      block('motor', 'component', '直流电机（电枢+机械）', 520, 140, {
        componentId: 'builtin.dc-motor',
        R: 1,
        L: 0.001,
        Ke: 0.01,
        Kt: 0.01,
        J: 0.0001,
        B: 0.00001,
      }),
      block('scope', 'scope', '转速 / 电枢电压', 780, 30, {
        bufferSize: 30000,
        timeWindow: 0.02,
      }),
    ],
    [
      link('c1', ['ref', 'y'], ['pi', 'r']),
      link('c2', ['motor', 'out1'], ['pi', 'y']),
      link('c3', ['pi', 'u'], ['motor', 'in1']),
      link('c4', ['ref', 'y'], ['scope', 'ch1']),
      link('c5', ['motor', 'out1'], ['scope', 'ch2']),
      link('c6', ['pi', 'u'], ['scope', 'ch3']),
    ],
    ['builtin.dc-motor', 'builtin.diansai-pi'],
  )
}

function createTemperatureExample(): Project {
  return project(
    '温度 PID 控制',
    [
      block('ref', 'function', '60°C 阶跃', 0, 160, {
        waveform: 'step',
        amplitude: 60,
        frequency: 50,
        offset: 0,
        startTime: 0,
        softStart: 0,
      }),
      controller('pid', 'builtin.diansai-pid', '温度 PID', 260, 60, {
        kp: 0.5,
        ki: 0.0002,
        kd: 0,
        tf: 0.1,
        out_min: 0,
        out_max: 100,
        initial_output: 0,
        derivative_on_measurement: false,
      }),
      block('plant', 'component', '加热对象（τ=0.5 s）', 520, 160, {
        componentId: 'builtin.first-order',
        K: 1,
        tau: 0.5,
      }),
      block('scope', 'scope', '温度 / 加热功率', 780, 40, {
        bufferSize: 40000,
        timeWindow: 0.2,
      }),
    ],
    [
      link('c1', ['ref', 'y'], ['pid', 'r']),
      link('c2', ['plant', 'out1'], ['pid', 'y']),
      link('c3', ['pid', 'u'], ['plant', 'in1']),
      link('c4', ['ref', 'y'], ['scope', 'ch1']),
      link('c5', ['plant', 'out1'], ['scope', 'ch2']),
      link('c6', ['pid', 'u'], ['scope', 'ch3']),
    ],
    ['builtin.first-order', 'builtin.diansai-pid'],
  )
}

function createSecondOrderExample(): Project {
  return project(
    '二阶系统 PID 调参',
    [
      block('ref', 'function', '单位阶跃', 0, 160, {
        waveform: 'step',
        amplitude: 1,
        frequency: 50,
        offset: 0,
        startTime: 0,
        softStart: 0,
      }),
      controller('pid', 'builtin.diansai-pid', 'PID 控制器', 260, 60, {
        kp: 6,
        ki: 0.002,
        kd: 0.1,
        tf: 0.001,
        out_min: -10,
        out_max: 10,
        initial_output: 0,
        derivative_on_measurement: false,
      }),
      block('plant', 'component', '二阶对象（ωn=10, ζ=0.1）', 520, 150, {
        componentId: 'builtin.second-order-underdamped',
        wn: 10,
        zeta: 0.1,
        K: 1,
      }),
      block('scope', 'scope', '阶跃响应', 780, 40, {
        bufferSize: 40000,
        timeWindow: 0.5,
      }),
    ],
    [
      link('c1', ['ref', 'y'], ['pid', 'r']),
      link('c2', ['plant', 'out1'], ['pid', 'y']),
      link('c3', ['pid', 'u'], ['plant', 'in1']),
      link('c4', ['ref', 'y'], ['scope', 'ch1']),
      link('c5', ['plant', 'out1'], ['scope', 'ch2']),
      link('c6', ['pid', 'u'], ['scope', 'ch3']),
    ],
    ['builtin.second-order-underdamped', 'builtin.diansai-pid'],
  )
}

function createBuckCascadeExample(): Project {
  return project(
    'Buck 电压电流双闭环',
    [
      block('ref', 'function', '12V 阶跃参考', 0, 160, {
        waveform: 'step',
        amplitude: 12,
        frequency: 50,
        offset: 0,
        startTime: 0,
        softStart: 0,
      }),
      controller('vpi', 'builtin.diansai-pi', '电压外环 PI', 260, 60, {
        kp: 0.5,
        ki: 0.0005,
        out_min: 0,
        out_max: 10,
        initial_output: 0,
      }),
      controller('ipi', 'builtin.diansai-pi', '电流内环 PI', 520, 60, {
        kp: 0.02,
        ki: 0.0001,
        out_min: 0,
        out_max: 0.95,
        initial_output: 0,
      }),
      block('vin', 'gain', '输入电压 Vin', 780, 160, { k: 24 }),
      block('lc', 'component', 'Buck LC 滤波', 1040, 160, {
        componentId: 'builtin.lc',
        L: 0.0001,
        C: 0.00047,
        R: 2,
      }),
      block('scope', 'scope', '电压 / 电流双闭环', 1300, 40, {
        bufferSize: 40000,
        timeWindow: 0.02,
        triggerMode: 'auto',
        triggerEdge: 'rising',
        triggerLevel: 0,
        triggerSource: 'ch1',
      }),
    ],
    [
      link('c1', ['ref', 'y'], ['vpi', 'r']),
      link('c2', ['lc', 'out1'], ['vpi', 'y']),
      link('c3', ['vpi', 'u'], ['ipi', 'r']),
      link('c4', ['lc', 'out2'], ['ipi', 'y']),
      link('c5', ['ipi', 'u'], ['vin', 'u']),
      link('c6', ['vin', 'y'], ['lc', 'in1']),
      link('c7', ['ref', 'y'], ['scope', 'ch1']),
      link('c8', ['lc', 'out1'], ['scope', 'ch2']),
      link('c9', ['vpi', 'u'], ['scope', 'ch3']),
      link('c10', ['lc', 'out2'], ['scope', 'ch4']),
      link('c11', ['ipi', 'u'], ['scope', 'ch5']),
    ],
    ['builtin.lc', 'builtin.diansai-pi'],
  )
}

function createMotorCascadeExample(): Project {
  return project(
    '直流电机双闭环调速',
    [
      block('ref', 'function', '100 rad/s 阶跃', 0, 160, {
        waveform: 'step',
        amplitude: 100,
        frequency: 50,
        offset: 0,
        startTime: 0,
        softStart: 0,
      }),
      controller('spi', 'builtin.diansai-pi', '转速外环 PI', 260, 60, {
        kp: 0.2,
        ki: 0.0005,
        out_min: -10,
        out_max: 10,
        initial_output: 0,
      }),
      controller('ipi', 'builtin.diansai-pi', '电流内环 PI', 520, 60, {
        kp: 2,
        ki: 0.01,
        out_min: -24,
        out_max: 24,
        initial_output: 0,
      }),
      block('motor', 'component', '直流电机（电枢+机械）', 780, 160, {
        componentId: 'builtin.dc-motor',
        R: 1,
        L: 0.001,
        Ke: 0.01,
        Kt: 0.01,
        J: 0.0001,
        B: 0.00001,
      }),
      block('scope', 'scope', '转速 / 电流 / 电压', 1040, 140, {
        bufferSize: 40000,
        timeWindow: 0.1,
        triggerMode: 'auto',
        triggerEdge: 'rising',
        triggerLevel: 50,
        triggerSource: 'ch1',
      }),
    ],
    [
      link('c1', ['ref', 'y'], ['spi', 'r']),
      link('c2', ['motor', 'out1'], ['spi', 'y']),
      link('c3', ['spi', 'u'], ['ipi', 'r']),
      link('c4', ['motor', 'out2'], ['ipi', 'y']),
      link('c5', ['ipi', 'u'], ['motor', 'in1']),
      link('c7', ['ref', 'y'], ['scope', 'ch1']),
      link('c8', ['motor', 'out1'], ['scope', 'ch2']),
      link('c9', ['spi', 'u'], ['scope', 'ch3']),
      link('c10', ['motor', 'out2'], ['scope', 'ch4']),
      link('c11', ['ipi', 'u'], ['scope', 'ch5']),
    ],
    ['builtin.dc-motor', 'builtin.diansai-pi'],
  )
}

function createMotorPositionExample(): Project {
  return project(
    '直流电机位置环',
    [
      block('ref', 'function', '1 rad 位置阶跃', 0, 160, {
        waveform: 'step',
        amplitude: 1,
        frequency: 50,
        offset: 0,
        startTime: 0,
        softStart: 0,
      }),
      controller('pp', 'builtin.diansai-p', '位置 P 控制器', 260, 60, {
        kp: 4,
        out_min: -100,
        out_max: 100,
      }),
      controller('spi', 'builtin.diansai-pi', '转速内环 PI', 520, 60, {
        kp: 0.2,
        ki: 0.0005,
        out_min: -10,
        out_max: 10,
        initial_output: 0,
      }),
      block('motor', 'component', '直流电机（转速输出）', 780, 140, {
        componentId: 'builtin.dc-motor',
        R: 1,
        L: 0.001,
        Ke: 0.01,
        Kt: 0.01,
        J: 0.0001,
        B: 0.00001,
      }),
      block('pos', 'integrator', '转速积分 → 位置', 780, 320, { initial: 0 }),
      block('scope', 'scope', '位置 / 转速', 1040, 60, {
        bufferSize: 40000,
        timeWindow: 0.4,
        triggerMode: 'auto',
        triggerEdge: 'rising',
        triggerLevel: 0.5,
        triggerSource: 'ch1',
      }),
    ],
    [
      link('c1', ['ref', 'y'], ['pp', 'r']),
      link('c2', ['pos', 'y'], ['pp', 'y']),
      link('c3', ['pp', 'u'], ['spi', 'r']),
      link('c4', ['motor', 'out1'], ['spi', 'y']),
      link('c5', ['spi', 'u'], ['motor', 'in1']),
      link('c6', ['motor', 'out1'], ['pos', 'u']),
      link('c7', ['ref', 'y'], ['scope', 'ch1']),
      link('c8', ['pos', 'y'], ['scope', 'ch2']),
      link('c9', ['motor', 'out1'], ['scope', 'ch3']),
      link('c10', ['spi', 'u'], ['scope', 'ch4']),
    ],
    ['builtin.dc-motor', 'builtin.diansai-p', 'builtin.diansai-pi'],
  )
}

function createSignalFilterExample(): Project {
  const wn = 2 * Math.PI * 100
  const zeta = Math.SQRT1_2
  return project(
    '正弦 + 噪声滤波',
    [
      block('sine', 'function', '50Hz 正弦', 0, 80, {
        waveform: 'sine',
        amplitude: 1,
        frequency: 50,
        offset: 0,
        softStart: 0,
        noiseSeed: 1,
      }),
      block('noise', 'function', '宽带噪声', 0, 260, {
        waveform: 'noise',
        amplitude: 0.3,
        frequency: 50,
        offset: 0,
        softStart: 0,
        noiseSeed: 7,
      }),
      block('sum', 'sum', '正弦 + 噪声', 260, 160, {
        signs: [1, 1, 0, 0],
      }),
      block('lp', 'component', '100Hz 二阶低通（ζ=0.707）', 520, 160, {
        componentId: 'builtin.second-order',
        wn,
        zeta,
        K: 1,
      }),
      block('scope', 'scope', '滤波前后对比', 780, 40, {
        bufferSize: 40000,
        timeWindow: 0.05,
        triggerMode: 'auto',
        triggerEdge: 'rising',
        triggerLevel: 0,
        triggerSource: 'ch1',
      }),
    ],
    [
      link('c1', ['sine', 'y'], ['sum', 'a']),
      link('c2', ['noise', 'y'], ['sum', 'b']),
      link('c3', ['sum', 'y'], ['lp', 'in1']),
      link('c4', ['sine', 'y'], ['scope', 'ch1']),
      link('c5', ['sum', 'y'], ['scope', 'ch2']),
      link('c6', ['lp', 'out1'], ['scope', 'ch3']),
    ],
    ['builtin.second-order'],
  )
}

function createGridCurrentExample(): Project {
  return project(
    '并网电流环 QPR',
    [
      block('ref', 'function', '2A RMS 电流参考', 0, 160, {
        waveform: 'sine',
        amplitude: 2.8,
        frequency: 50,
        offset: 0,
        softStart: 0.1,
      }),
      controller('qpr', 'builtin.diansai-qpr', '电流 QPR', 260, 60, {
        kp: 0,
        kr: 2,
        f0: 50,
        wc: 5,
        out_min: -1,
        out_max: 1,
      }),
      block('bridge', 'gain', '桥电压增益', 520, 160, { k: 400 }),
      block('l', 'component', '并网 LCL/LC 滤波', 780, 150, {
        componentId: 'builtin.lc',
        L: 0.002,
        C: 0.00001,
        R: 12,
      }),
      block('scope', 'scope', '电流跟踪', 1040, 40, {
        bufferSize: 30000,
        timeWindow: 0.04,
      }),
    ],
    [
      link('c1', ['ref', 'y'], ['qpr', 'r']),
      link('c2', ['l', 'out2'], ['qpr', 'y']),
      link('c3', ['qpr', 'u'], ['bridge', 'u']),
      link('c4', ['bridge', 'y'], ['l', 'in1']),
      link('c5', ['ref', 'y'], ['scope', 'ch1']),
      link('c6', ['l', 'out2'], ['scope', 'ch2']),
      link('c7', ['qpr', 'u'], ['scope', 'ch3']),
    ],
    ['builtin.lc', 'builtin.diansai-qpr'],
  )
}

export const exampleProjects: ExampleProject[] = [
  {
    id: 'vcm',
    name: '单相逆变器 VCM 闭环',
    description: '前馈 + PI 电压外环 + QPR 电流内环 + LC，24V RMS/50Hz 波形。',
    create: createVcmExample,
  },
  {
    id: 'buck-voltage',
    name: 'Buck 恒压变换器',
    description: '12V 阶跃参考 → 增量 PI 电压环 → 占空比限幅 → Buck LC → 输出反馈。',
    create: createBuckVoltageExample,
  },
  {
    id: 'buck-current',
    name: 'Buck 恒流电子负载',
    description: '2A 恒流参考 → PI 电流环 → 占空比限幅 → Buck LC，观察电流跟踪。',
    create: createBuckCurrentExample,
  },
  {
    id: 'motor-speed',
    name: '直流电机调速',
    description: '速度环 PI + 直流电机组件，24V 输出限幅。',
    create: createMotorSpeedExample,
  },
  {
    id: 'temperature',
    name: '温度 PID 控制',
    description: '60°C 阶跃 → 增量 PID → 一阶加热对象（τ=0.5s），0~100% 输出限幅。',
    create: createTemperatureExample,
  },
  {
    id: 'second-order',
    name: '二阶系统 PID 调参',
    description: 'ωn=10、ζ=0.1 的二阶对象 + PID，练习 Kp/Ki/Kd 与超调/调节时间。',
    create: createSecondOrderExample,
  },
  {
    id: 'grid-current',
    name: '并网电流环 QPR',
    description: '2A RMS/50Hz 电流参考 → QPR → 桥电压增益 → LC 滤波，观察交流量跟踪。',
    create: createGridCurrentExample,
  },
  {
    id: 'buck-cascade',
    name: 'Buck 电压电流双闭环',
    description: '12V 电压外环输出电流参考，电流内环输出占空比；经典电源双环结构。',
    create: createBuckCascadeExample,
  },
  {
    id: 'motor-cascade',
    name: '直流电机双闭环调速',
    description: '转速外环 + 电流内环 + 直流电机组件，观察限流与调速过程。',
    create: createMotorCascadeExample,
  },
  {
    id: 'motor-position',
    name: '直流电机位置环',
    description: '位置 P + 转速 PI 串级，转速积分得到位置，适合舵机/云台类题目。',
    create: createMotorPositionExample,
  },
  {
    id: 'signal-filter',
    name: '正弦 + 噪声滤波',
    description: '50Hz 正弦叠加可复现噪声，经 100Hz 二阶低通；示波器用 ch1 触发。',
    create: createSignalFilterExample,
  },
]
