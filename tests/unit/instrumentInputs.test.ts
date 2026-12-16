import { describe, expect, it } from 'vitest'
import { compileProject } from '../../src/engine/compile'
import { validateProject } from '../../src/schema/validate'
import type { BlockInstance, Connection, Project } from '../../src/schema/project'

function block(id: string, type: string, params: Record<string, unknown> = {}): BlockInstance {
  return { id, type, name: id, position: { x: 0, y: 0 }, params }
}

function connection(id: string, from: [string, string], to: [string, string]): Connection {
  return { id, from: { blockId: from[0], port: from[1] }, to: { blockId: to[0], port: to[1] } }
}

function projectWith(blocks: BlockInstance[], connections: Connection[]): Project {
  return {
    version: 1,
    meta: { name: 'instrument-input-test', createdAt: '', updatedAt: '' },
    global: { tickRate: 20000, mode: 'max' },
    blocks,
    connections,
    components: [],
  }
}

describe('示波器与数显笔的信号接入', () => {
  it('示波器通道可同时接入数值、bool 与触发信号', () => {
    const project = projectWith(
      [
        block('one', 'constant', { value: 1 }),
        block('zero', 'constant', { value: 0 }),
        block('trig', 'triggerOut', { mode: 'level' }),
        block('cmp', 'compare', { mode: 'gt' }),
        block('scope', 'scope', { bufferSize: 100, timeWindow: 0.02 }),
      ],
      [
        connection('c0', ['one', 'v'], ['trig', 'u']),
        connection('c1', ['one', 'v'], ['cmp', 'a']),
        connection('c2', ['zero', 'v'], ['cmp', 'b']),
        connection('c3', ['trig', 'trig'], ['scope', 'ch1']),
        connection('c4', ['cmp', 'y'], ['scope', 'ch2']),
        connection('c5', ['one', 'v'], ['scope', 'ch3']),
      ],
    )
    const errors = validateProject(project).filter((issue) => issue.severity === 'error')
    expect(errors).toEqual([])

    const { simulation, issues } = compileProject(project)
    expect(issues.filter((issue) => issue.severity === 'error')).toEqual([])
    expect(simulation).not.toBeNull()
    simulation!.advance(1)
    const frame = simulation!.getScopeFrames().find((entry) => entry.scopeId === 'scope')
    expect(frame?.channels.map((channel) => channel.portId)).toEqual(['ch1', 'ch2', 'ch3'])
    for (const channel of frame?.channels ?? []) {
      expect(channel.data[channel.data.length - 1]).toBe(1)
    }
  })

  it('数显笔探针可接入 bool 信号', () => {
    const project = projectWith(
      [
        block('one', 'constant', { value: 1 }),
        block('zero', 'constant', { value: 0 }),
        block('cmp', 'compare', { mode: 'gt' }),
        block('probe', 'probe'),
      ],
      [
        connection('c1', ['one', 'v'], ['cmp', 'a']),
        connection('c2', ['zero', 'v'], ['cmp', 'b']),
        connection('c3', ['cmp', 'y'], ['probe', 'u']),
      ],
    )
    expect(validateProject(project).filter((issue) => issue.severity === 'error')).toEqual([])
    const { simulation } = compileProject(project)
    expect(simulation).not.toBeNull()
    simulation!.advance(1)
    expect(simulation!.getProbeReadings().probe.value).toBe(1)
  })
})
