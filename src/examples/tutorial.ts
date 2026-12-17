import type { BlockInstance, Connection, Project } from '../schema/project'

function block(
  id: string,
  type: string,
  name: string,
  x: number,
  y: number,
  params: Record<string, unknown>,
): BlockInstance {
  return { id, type, name, position: { x, y }, params }
}

function link(id: string, from: [string, string], to: [string, string]): Connection {
  return {
    id,
    from: { blockId: from[0], port: from[1] },
    to: { blockId: to[0], port: to[1] },
  }
}

/** 新手教程练习工程：一个可以直接运行并观察波形的简单放大链路。 */
export function createTutorialPracticeProject(): Project {
  const now = new Date().toISOString()
  return {
    version: 1,
    meta: { name: '新手练习：信号放大与测量', createdAt: now, updatedAt: now },
    global: { tickRate: 20000, mode: 'realtime' },
    blocks: [
      block('src', 'function', '正弦信号源', 60, 140, {
        waveform: 'sine',
        amplitude: 1,
        frequency: 50,
        phase: 0,
        offset: 0,
      }),
      block('gain', 'gain', '增益 ×2', 300, 140, { k: 2 }),
      block('probe', 'probe', '数显笔', 540, 80, { decimals: 3 }),
      block('scope', 'scope', '示波器', 540, 320, {
        bufferSize: 20000,
        timeWindow: 0.04,
        triggerMode: 'auto',
        triggerEdge: 'rising',
        triggerLevel: 0,
        triggerSource: 'ch1',
        triggerHoldoff: 0,
        triggerPreFraction: 0.3,
      }),
    ],
    connections: [
      link('c1', ['src', 'y'], ['gain', 'u']),
      link('c2', ['gain', 'y'], ['probe', 'u']),
      link('c3', ['src', 'y'], ['scope', 'ch1']),
      link('c4', ['gain', 'y'], ['scope', 'ch2']),
    ],
    components: [],
    functionModules: [],
    functionInstances: [],
  }
}
