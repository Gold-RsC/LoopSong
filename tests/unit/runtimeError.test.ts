import { describe, expect, it } from 'vitest'
import { EngineHost } from '../../src/engine/host'
import type { EngineStatus } from '../../src/engine/types'
import type { BlockInstance, Connection, Project } from '../../src/schema/project'

function block(id: string, type: string, params: Record<string, unknown> = {}): BlockInstance {
  return {
    id,
    type,
    name: id,
    position: { x: 0, y: 0 },
    params,
    trigger: { period: 1, offset: 0, priority: 0 },
  }
}

function connection(id: string, from: [string, string], to: [string, string]): Connection {
  return {
    id,
    from: { blockId: from[0], port: from[1] },
    to: { blockId: to[0], port: to[1] },
  }
}

function projectWith(blocks: BlockInstance[], connections: Connection[]): Project {
  return {
    version: 1,
    meta: { name: 'runtime-error', createdAt: '', updatedAt: '' },
    global: { tickRate: 20000, mode: 'max' },
    blocks,
    connections,
    components: [],
  }
}

describe('运行时错误诊断', () => {
  it('EngineHost 把运行错误发布为带 blockId 的诊断', async () => {
    const host = new EngineHost()
    const statuses: EngineStatus[] = []
    await host.subscribeStatus((status) => {
      statuses.push(status)
    })
    const project = projectWith(
      [block('v1', 'variable', { initial: Number.MAX_VALUE }), block('g1', 'gain', { k: 10 })],
      [connection('c1', ['v1', 'v'], ['g1', 'u'])],
    )
    const loaded = await host.load(project)
    expect(loaded.ok).toBe(true)

    await host.step(1)
    const status = statuses[statuses.length - 1]
    expect(status.running).toBe(false)
    expect(status.error).toContain('输出 y')
    expect(status.error).toContain('+Infinity')
    expect(status.errorIssue).toMatchObject({
      severity: 'error',
      source: 'runtime',
      blockId: 'g1',
    })
    expect(status.errorIssue?.message).toBe(status.error)
  })
})
