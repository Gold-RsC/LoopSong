import { builtinComponents } from '../components/presets'
import { exampleObjects } from './objects'
import type { Project } from '../schema/project'

const availableById = new Map(
  [...builtinComponents, ...exampleObjects].map((component) => [component.id, component]),
)

export function createVcmExample(): Project {
  const now = new Date().toISOString()
  const referenceAmplitude = 33.9
  const frequency = 50
  const resistance = 12
  const capacitance = 1e-5
  const peakCapacitiveCurrent = capacitance * 2 * Math.PI * frequency * referenceAmplitude

  return {
    version: 1,
    meta: {
      name: '逆变器 VCM 闭环示例',
      createdAt: now,
      updatedAt: now,
    },
    global: { tickRate: 20000, mode: 'realtime' },
    blocks: [
      {
        id: 'fn-reference',
        type: 'function',
        name: '参考正弦 50Hz',
        position: { x: 0, y: 140 },
        params: {
          waveform: 'sine',
          amplitude: referenceAmplitude,
          frequency,
          phase: 0,
          offset: 0,
          duty: 0.5,
          startTime: 0,
          softStart: 0.2,
          noiseSeed: 1,
        },
        trigger: { period: 1, offset: 0, priority: 0 },
      },
      {
        id: 'pi-voltage',
        type: 'component',
        name: '电压外环 PI',
        position: { x: 250, y: 20 },
        params: {
          componentId: 'builtin.diansai-pi',
          kp: 0.05,
          ki: 0.001,
          out_min: -2,
          out_max: 2,
          initial_output: 0,
        },
        trigger: { period: 1, offset: 0, priority: 0 },
      },
      {
        id: 'ff-resistive',
        type: 'gain',
        name: '电阻电流前馈',
        position: { x: 250, y: 260 },
        params: { k: 1 / resistance },
        trigger: { period: 1, offset: 0, priority: 0 },
      },
      {
        id: 'ff-capacitive',
        type: 'function',
        name: '电容前馈（余弦）',
        position: { x: 250, y: 400 },
        params: {
          waveform: 'cosine',
          amplitude: peakCapacitiveCurrent,
          frequency,
          phase: 0,
          offset: 0,
          duty: 0.5,
          startTime: 0,
          softStart: 0.2,
          noiseSeed: 1,
        },
        trigger: { period: 1, offset: 0, priority: 0 },
      },
      {
        id: 'sum-ff',
        type: 'sum',
        name: '电流前馈求和',
        position: { x: 500, y: 320 },
        params: { signs: [1, 1, 0, 0] },
        trigger: { period: 1, offset: 0, priority: 0 },
      },
      {
        id: 'sum-current',
        type: 'sum',
        name: '电流参考求和',
        position: { x: 750, y: 140 },
        params: { signs: [1, 1, 0, 0] },
        trigger: { period: 1, offset: 0, priority: 0 },
      },
      {
        id: 'qpr-current',
        type: 'component',
        name: '电流内环 QPR',
        position: { x: 1000, y: 140 },
        params: {
          componentId: 'builtin.diansai-qpr',
          kp: 0,
          kr: 10,
          f0: 50,
          wc: 5,
          out_min: -1,
          out_max: 1,
        },
        trigger: { period: 1, offset: 0, priority: 0 },
      },
      {
        id: 'bridge',
        type: 'gain',
        name: '桥增益（K = Vdc）',
        position: { x: 1250, y: 140 },
        params: { k: 48 },
        trigger: { period: 1, offset: 0, priority: 0 },
      },
      {
        id: 'lc-filter',
        type: 'component',
        name: 'LC 滤波器',
        position: { x: 1500, y: 140 },
        params: {
          componentId: 'example.lc',
          L: 0.002,
          C: capacitance,
          R: resistance,
        },
        trigger: { period: 1, offset: 0, priority: 0 },
      },
      {
        id: 'scope-main',
        type: 'scope',
        name: '主示波器',
        position: { x: 1750, y: 20 },
        params: { bufferSize: 100000, timeWindow: 0.04 },
        trigger: { period: 1, offset: 0, priority: 0 },
      },
    ],
    connections: [
      {
        id: 'c-ref-pi',
        from: { blockId: 'fn-reference', port: 'y' },
        to: { blockId: 'pi-voltage', port: 'r' },
      },
      {
        id: 'c-uc-pi',
        from: { blockId: 'lc-filter', port: 'out1' },
        to: { blockId: 'pi-voltage', port: 'y' },
      },
      {
        id: 'c-ref-ffr',
        from: { blockId: 'fn-reference', port: 'y' },
        to: { blockId: 'ff-resistive', port: 'u' },
      },
      {
        id: 'c-ffr-sumff',
        from: { blockId: 'ff-resistive', port: 'y' },
        to: { blockId: 'sum-ff', port: 'a' },
      },
      {
        id: 'c-ffc-sumff',
        from: { blockId: 'ff-capacitive', port: 'y' },
        to: { blockId: 'sum-ff', port: 'b' },
      },
      {
        id: 'c-pi-sumcurrent',
        from: { blockId: 'pi-voltage', port: 'u' },
        to: { blockId: 'sum-current', port: 'a' },
      },
      {
        id: 'c-sumff-sumcurrent',
        from: { blockId: 'sum-ff', port: 'y' },
        to: { blockId: 'sum-current', port: 'b' },
      },
      {
        id: 'c-sumcurrent-qpr',
        from: { blockId: 'sum-current', port: 'y' },
        to: { blockId: 'qpr-current', port: 'r' },
      },
      {
        id: 'c-il-qpr',
        from: { blockId: 'lc-filter', port: 'out2' },
        to: { blockId: 'qpr-current', port: 'y' },
      },
      {
        id: 'c-qpr-bridge',
        from: { blockId: 'qpr-current', port: 'u' },
        to: { blockId: 'bridge', port: 'u' },
      },
      {
        id: 'c-bridge-lc',
        from: { blockId: 'bridge', port: 'y' },
        to: { blockId: 'lc-filter', port: 'in1' },
      },
      {
        id: 'c-ref-scope',
        from: { blockId: 'fn-reference', port: 'y' },
        to: { blockId: 'scope-main', port: 'ch1' },
      },
      {
        id: 'c-uc-scope',
        from: { blockId: 'lc-filter', port: 'out1' },
        to: { blockId: 'scope-main', port: 'ch2' },
      },
      {
        id: 'c-il-scope',
        from: { blockId: 'lc-filter', port: 'out2' },
        to: { blockId: 'scope-main', port: 'ch3' },
      },
      {
        id: 'c-iref-scope',
        from: { blockId: 'sum-current', port: 'y' },
        to: { blockId: 'scope-main', port: 'ch4' },
      },
    ],
    components: ['example.lc', 'builtin.diansai-pi', 'builtin.diansai-qpr'].map((id) =>
      structuredClone(availableById.get(id)!),
    ),
  }
}
