import { describe, expect, it } from 'vitest'
import { estimateBlockSize } from '../../src/layout/blockSize'
import { computeAutoLayout } from '../../src/layout/autoLayout'
import { auditGraphLayout } from '../../src/layout/audit'
import { NODE_WIDTH } from '../../src/layout/positions'
import type { BlockInstance, Connection } from '../../src/schema/project'

const scopeParams = {
  bufferSize: 1000,
  timeWindow: 0.02,
  triggerMode: 'auto',
  triggerEdge: 'rising',
  triggerLevel: 0,
  triggerSource: '',
}

function block(
  id: string,
  type: string,
  y = 0,
  params: Record<string, unknown> = {},
): BlockInstance {
  return { id, type, name: id, position: { x: 0, y }, params }
}

describe('节点尺寸估算与高节点防遮挡', () => {
  it('按端口 / 参数 / 探针结构估算高度，与画布节点实际高度一致', () => {
    expect(estimateBlockSize(block('c', 'constant', 0, { value: 1 }), []).height).toBe(111)
    expect(estimateBlockSize(block('g', 'gain', 0, { k: 1 }), []).height).toBe(132)
    expect(estimateBlockSize(block('s', 'saturation', 0, { min: -1, max: 1 }), []).height).toBe(150)
    expect(estimateBlockSize(block('scope', 'scope', 0, scopeParams), []).height).toBe(234)
    expect(estimateBlockSize(block('probe', 'probe', 0, { decimals: 3 }), []).height).toBe(132)
  })

  it('布局审计使用实际高度：高节点纵向重叠会被报告，自动布局会拉开间距', () => {
    const tallA = block('scope_a', 'scope', 0, scopeParams)
    const tallB = block('scope_b', 'scope', 200, scopeParams)
    const before = auditGraphLayout([tallA, tallB], [], '高节点')
    expect(before.some((issue) => issue.kind === 'overlap')).toBe(true)

    const positions = computeAutoLayout([tallA, tallB], [])
    const placed = [tallA, tallB].map((entry) => ({
      ...entry,
      position: positions.get(entry.id)!,
    }))
    expect(auditGraphLayout(placed, [], '高节点')).toEqual([])
    const a = placed[0]
    const b = placed[1]
    const aHeight = estimateBlockSize(a, []).height
    const bHeight = estimateBlockSize(b, []).height
    expect(a.position.x).toBeLessThan(b.position.x + NODE_WIDTH)
    expect(Math.max(a.position.y, b.position.y)).toBeGreaterThanOrEqual(
      Math.min(a.position.y + aHeight, b.position.y + bHeight),
    )
  })

  it('自动布局为不同高度的同层节点预留真实高度，不产生遮挡', () => {
    const blocks: BlockInstance[] = [
      block('src', 'constant', 0, { value: 1 }),
      block('scope', 'scope', 0, scopeParams),
      block('gain', 'gain', 0, { k: 2 }),
    ]
    const connections: Connection[] = [
      { id: 'c1', from: { blockId: 'src', port: 'v' }, to: { blockId: 'scope', port: 'ch1' } },
      { id: 'c2', from: { blockId: 'src', port: 'v' }, to: { blockId: 'gain', port: 'u' } },
    ]
    const positions = computeAutoLayout(blocks, connections)
    const placed = blocks.map((entry) => ({ ...entry, position: positions.get(entry.id)! }))
    expect(auditGraphLayout(placed, connections, '混合高度')).toEqual([])
  })
})
