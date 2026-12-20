import { describe, expect, it } from 'vitest'
import { auditGroupLayout, computeGroupBounds } from '../../src/layout/groups'
import { computeAutoLayout } from '../../src/layout/autoLayout'
import { auditProjectLayout } from '../../src/layout/audit'
import { NODE_HEIGHT, NODE_WIDTH } from '../../src/layout/positions'
import {
  decodeProject,
  type BlockInstance,
  type Connection,
  type ProjectGroup,
} from '../../src/schema/project'

function block(id: string, x = 0, y = 0, group?: string, type = 'gain'): BlockInstance {
  return {
    id,
    type,
    name: id,
    position: { x, y },
    params: {},
    ...(group ? { group } : {}),
  }
}

function connection(id: string, from: string, to: string): Connection {
  return { id, from: { blockId: from, port: 'y' }, to: { blockId: to, port: 'u' } }
}

const groups: ProjectGroup[] = [
  { id: 'a', label: '分组 A', color: '#4ea8ff' },
  { id: 'b', label: '分组 B', color: '#ff9f6b' },
]

describe('分组区域与不重叠约束', () => {
  it('computeGroupBounds 按成员节点和真实尺寸计算包围盒', () => {
    const blocks = [block('m1', 100, 100, 'a'), block('other', 600, 100)]
    const bounds = computeGroupBounds([groups[0]], blocks)
    expect(bounds).toHaveLength(1)
    expect(bounds[0].members.map((member) => member.id)).toEqual(['m1'])
    expect(bounds[0].box).toEqual({
      left: 100 - 26,
      top: 100 - 46,
      right: 100 + NODE_WIDTH + 26,
      bottom: 100 + NODE_HEIGHT + 26,
    })
  })

  it('组与组、组与未归属元件重叠时报告问题', () => {
    // A 在左、B 在右，但一个未归属元件落在 A 的包围盒里
    const intruderBlocks = [
      block('a1', 100, 100, 'a'),
      block('b1', 600, 100, 'b'),
      block('intruder', 130, 130),
    ]
    const issues = auditGroupLayout(groups, intruderBlocks)
    expect(issues.some((issue) => issue.kind === 'group-block-overlap')).toBe(true)
    expect(issues.some((issue) => issue.blockIds.includes('intruder'))).toBe(true)

    // 两个分组的包围盒重叠
    const overlappingBlocks = [block('a1', 100, 100, 'a'), block('b1', 180, 100, 'b')]
    const overlapIssues = auditGroupLayout(groups, overlappingBlocks)
    expect(overlapIssues.some((issue) => issue.kind === 'group-overlap')).toBe(true)

    // 间距足够时不报问题
    const validBlocks = [
      block('a1', 100, 100, 'a'),
      block('b1', 600, 100, 'b'),
      block('u', 1100, 100),
    ]
    expect(auditGroupLayout(groups, validBlocks)).toEqual([])
  })

  it('auditProjectLayout 同时检查顶层与组件内部组', () => {
    const raw = {
      version: 1,
      meta: {
        name: '分组审计',
        createdAt: '2026-12-20T00:00:00.000Z',
        updatedAt: '2026-12-20T00:00:00.000Z',
      },
      global: { tickRate: 1000, mode: 'realtime' },
      groups,
      blocks: [block('a1', 100, 100, 'a'), block('b1', 160, 100, 'b')],
      connections: [],
      components: [
        {
          id: 'c',
          name: '组件',
          description: '',
          inputs: [],
          outputs: [],
          params: [],
          groups: [{ id: 'inner', label: '内部组' }],
          blocks: [block('inner1', 50, 50, 'inner'), block('intruder', 80, 80)],
          connections: [],
        },
      ],
    }
    const issues = auditProjectLayout(decodeProject(JSON.stringify(raw)))
    expect(
      issues.some((issue) => issue.kind === 'group-overlap' && issue.graph.includes('分组审计')),
    ).toBe(true)
    expect(
      issues.some((issue) => issue.kind === 'group-block-overlap' && issue.graph.includes('组件')),
    ).toBe(true)
  })

  it('自动布局把分组作为布局单元，组不与元件、组不与组重叠', () => {
    // 分组 A 的成员在拓扑上跨过中间未归属元件 c，原布局很容易把 c 包进 A 的盒子
    const blocks = [
      block('a1', 900, 50, 'a'),
      block('b1', 50, 300, 'b'),
      block('c', 500, 100),
      block('d', 1200, 500),
    ]
    const connections = [
      connection('c1', 'a1', 'c'),
      connection('c2', 'c', 'b1'),
      connection('c3', 'b1', 'd'),
    ]
    const positions = computeAutoLayout(blocks, connections, groups)
    const placed = blocks.map((entry) => ({ ...entry, position: positions.get(entry.id)! }))
    for (const entry of placed) {
      expect(Number.isFinite(entry.position.x)).toBe(true)
      expect(Number.isFinite(entry.position.y)).toBe(true)
    }
    // 节点之间不重叠
    for (let left = 0; left < placed.length; left += 1) {
      for (let right = left + 1; right < placed.length; right += 1) {
        const a = placed[left]
        const b = placed[right]
        const overlapX = Math.abs(a.position.x - b.position.x) < NODE_WIDTH
        const overlapY = Math.abs(a.position.y - b.position.y) < NODE_HEIGHT
        expect(overlapX && overlapY, `${a.id} 与 ${b.id} 重叠`).toBe(false)
      }
    }
    // 分组区域约束全部满足
    expect(auditGroupLayout(groups, placed)).toEqual([])
  })

  it('自动布局在分组内部多成员时同样满足不重叠约束', () => {
    const members = [
      block('a1', 0, 0, 'a', 'constant'),
      block('a2', 400, 120, 'a', 'gain'),
      block('a3', 800, 0, 'a', 'sum'),
      block('u1', 200, 0),
      block('b1', 600, 0, 'b'),
    ]
    const connections = [
      connection('c1', 'a1', 'a2'),
      connection('c2', 'a2', 'a3'),
      connection('c3', 'a3', 'u1'),
      connection('c4', 'u1', 'b1'),
      connection('c5', 'b1', 'a1'),
    ]
    const positions = computeAutoLayout(members, connections, groups)
    const placed = members.map((entry) => ({ ...entry, position: positions.get(entry.id)! }))
    expect(auditGroupLayout(groups, placed)).toEqual([])
    for (let left = 0; left < placed.length; left += 1) {
      for (let right = left + 1; right < placed.length; right += 1) {
        const a = placed[left]
        const b = placed[right]
        const overlapX = Math.abs(a.position.x - b.position.x) < NODE_WIDTH
        const overlapY = Math.abs(a.position.y - b.position.y) < NODE_HEIGHT
        expect(overlapX && overlapY, `${a.id} 与 ${b.id} 重叠`).toBe(false)
      }
    }
  })
})
