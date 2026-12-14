import { describe, expect, it } from 'vitest'
import { computeAutoLayout } from '../../src/layout/autoLayout'
import { NODE_HEIGHT, NODE_WIDTH } from '../../src/layout/positions'
import type { BlockInstance, Connection } from '../../src/schema/project'

function block(id: string, type = 'gain', x = 0, y = 0): BlockInstance {
  return {
    id,
    type,
    name: id,
    position: { x, y },
    params: {},
    trigger: { period: 1, offset: 0, priority: 0 },
  }
}

function connection(id: string, from: string, to: string): Connection {
  return {
    id,
    from: { blockId: from, port: 'y' },
    to: { blockId: to, port: 'u' },
  }
}

describe('自动布局', () => {
  it('按数据流分层，反馈边不会把节点持续向右推', () => {
    const blocks = [
      block('a', 'constant', 0, 0),
      block('b', 'sum', 100, 0),
      block('c', 'gain', 200, 0),
      block('out', 'componentOutput', 300, 0),
    ]
    const connections = [
      connection('c1', 'a', 'b'),
      connection('c2', 'b', 'c'),
      connection('c3', 'c', 'b'),
      connection('c4', 'a', 'out'),
    ]
    const positions = computeAutoLayout(blocks, connections)
    expect(positions.get('a')?.x).toBeLessThan(positions.get('b')?.x ?? 0)
    expect(positions.get('b')?.x).toBeLessThan(positions.get('c')?.x ?? 0)
    expect(positions.get('out')?.x).toBe(positions.get('c')?.x)
  })

  it('所有节点使用真实节点足迹且互不重叠', () => {
    const blocks = [
      block('a', 'constant'),
      block('b', 'gain'),
      block('c', 'sum'),
      block('d', 'multiply'),
      block('e', 'scope'),
    ]
    const connections = [
      connection('c1', 'a', 'b'),
      connection('c2', 'a', 'c'),
      connection('c3', 'b', 'd'),
      connection('c4', 'c', 'd'),
      connection('c5', 'd', 'e'),
      connection('c6', 'e', 'b'),
    ]
    const positions = computeAutoLayout(blocks, connections)
    for (const position of positions.values()) {
      expect(Number.isFinite(position.x)).toBe(true)
      expect(Number.isFinite(position.y)).toBe(true)
    }
    for (const left of blocks) {
      for (const right of blocks) {
        if (left.id >= right.id) {
          continue
        }
        const a = positions.get(left.id)
        const b = positions.get(right.id)
        expect(a && b).toBeTruthy()
        if (!a || !b) {
          continue
        }
        const xOverlap = Math.abs(a.x - b.x) < NODE_WIDTH
        const yOverlap = Math.abs(a.y - b.y) < NODE_HEIGHT
        expect(xOverlap && yOverlap, `${left.id} 与 ${right.id} 重叠`).toBe(false)
      }
    }
  })
})
