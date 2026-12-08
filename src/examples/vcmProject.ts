import type { Project } from '../schema/project'

export function createVcmExample(): Project {
  const now = new Date().toISOString()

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
        position: { x: 40, y: 180 },
        params: {
          waveform: 'sine',
          amplitude: 33.9,
          frequency: 50,
          phase: 0,
          offset: 0,
          duty: 0.5,
          startTime: 0,
          noiseSeed: 1,
        },
        trigger: { period: 1, offset: 0, priority: 0 },
      },
      {
        id: 'pi-voltage',
        type: 'pi',
        name: '电压外环 PI',
        position: { x: 330, y: 110 },
        params: {
          kp: 0.05,
          ki: 10,
          outMin: -10,
          outMax: 10,
          antiWindup: 'backcalc',
          kb: 0.1,
          initialOutput: 0,
          ffEnabled: false,
        },
        trigger: { period: 1, offset: 0, priority: 0 },
      },
      {
        id: 'qpr-current',
        type: 'qpr',
        name: '电流内环 QPR',
        position: { x: 620, y: 110 },
        params: {
          kp: 0.2,
          kr: 50,
          f0: 50,
          wc: 5,
          outMin: -1,
          outMax: 1,
          initialOutput: 0,
          ffEnabled: false,
        },
        trigger: { period: 1, offset: 0, priority: 0 },
      },
      {
        id: 'bridge',
        type: 'bridgeGain',
        name: '桥增益',
        position: { x: 910, y: 180 },
        params: { vdc: 48 },
        trigger: { period: 1, offset: 0, priority: 0 },
      },
      {
        id: 'lc-filter',
        type: 'lc',
        name: 'LC 滤波器',
        position: { x: 1200, y: 170 },
        params: { l: 0.002, c: 0.00001, r: 12 },
        trigger: { period: 1, offset: 0, priority: 0 },
      },
      {
        id: 'scope-main',
        type: 'scope',
        name: '主示波器',
        position: { x: 1490, y: 40 },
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
        from: { blockId: 'lc-filter', port: 'y' },
        to: { blockId: 'pi-voltage', port: 'y' },
      },
      {
        id: 'c-pi-qpr',
        from: { blockId: 'pi-voltage', port: 'u' },
        to: { blockId: 'qpr-current', port: 'r' },
      },
      {
        id: 'c-il-qpr',
        from: { blockId: 'lc-filter', port: 'i' },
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
        to: { blockId: 'lc-filter', port: 'u' },
      },
      {
        id: 'c-ref-scope',
        from: { blockId: 'fn-reference', port: 'y' },
        to: { blockId: 'scope-main', port: 'ch1' },
      },
      {
        id: 'c-uc-scope',
        from: { blockId: 'lc-filter', port: 'y' },
        to: { blockId: 'scope-main', port: 'ch2' },
      },
      {
        id: 'c-il-scope',
        from: { blockId: 'lc-filter', port: 'i' },
        to: { blockId: 'scope-main', port: 'ch3' },
      },
      {
        id: 'c-u-scope',
        from: { blockId: 'qpr-current', port: 'u' },
        to: { blockId: 'scope-main', port: 'ch4' },
      },
    ],
  }
}
