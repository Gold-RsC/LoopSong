import { describe, expect, it } from 'vitest'
import { hydrateBuiltinProject } from '../../src/components/hydrate'
import { compileProject } from '../../src/engine/compile'
import { evaluateProject } from '../../src/engine/testbench'
import { computeAutoLayout } from '../../src/layout/autoLayout'
import { auditGraphLayout, auditProjectLayout } from '../../src/layout/audit'
import { componentBlockSize, computeComponentFrameLayout } from '../../src/layout/componentFrame'
import { NODE_HEIGHT, NODE_WIDTH } from '../../src/layout/positions'
import {
  decodeProject,
  type BlockInstance,
  type ComponentDefinition,
  type Connection,
} from '../../src/schema/project'

function gainComponent(overrides: Partial<ComponentDefinition> = {}): ComponentDefinition {
  return {
    id: 'gain_group',
    name: '增益分组',
    description: '',
    inputs: [{ id: 'x', label: '输入 x' }],
    outputs: [{ id: 'y', label: '输出 y' }],
    params: [{ id: 'k', label: '增益', kind: 'number', defaultValue: 2 }],
    blocks: [
      {
        id: 'in_x',
        type: 'componentInput',
        name: '输入 x',
        position: { x: 0, y: 80 },
        params: { portId: 'x' },
      },
      {
        id: 'gain',
        type: 'gain',
        name: '内部增益',
        position: { x: 300, y: 80 },
        params: { k: { $param: 'k' } },
      },
      {
        id: 'out_y',
        type: 'componentOutput',
        name: '输出 y',
        position: { x: 600, y: 80 },
        params: { portId: 'y' },
      },
    ],
    connections: [
      { id: 'c1', from: { blockId: 'in_x', port: 'y' }, to: { blockId: 'gain', port: 'u' } },
      { id: 'c2', from: { blockId: 'gain', port: 'y' }, to: { blockId: 'out_y', port: 'u' } },
    ],
    ...overrides,
  }
}

function makeProject(
  components: ComponentDefinition[],
  blocks: BlockInstance[],
  connections: Connection[],
  testbench: Record<string, unknown>,
  extra: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    version: 1,
    meta: {
      name: '组件分组测试',
      createdAt: '2026-12-20T00:00:00.000Z',
      updatedAt: '2026-12-20T00:00:00.000Z',
    },
    global: { tickRate: 1000, mode: 'realtime' },
    flatMode: true,
    blocks,
    connections,
    components,
    testbench,
    ...extra,
  }
}

function decode(raw: Record<string, unknown>) {
  return hydrateBuiltinProject(decodeProject(JSON.stringify(raw)))
}

function constantBlock(id: string, value: number, x = 0, y = 0): BlockInstance {
  return {
    id,
    type: 'constant',
    name: id,
    position: { x, y },
    params: { value },
    constexpr: true,
  }
}

function gainBlock(id: string, k: number, x = 0, y = 0): BlockInstance {
  return { id, type: 'gain', name: id, position: { x, y }, params: { k } }
}

describe('组件以分组形式展现', () => {
  it('扁平框尺寸由内部布局与端口栏计算，并支持嵌套组件尺寸适配', () => {
    const component = gainComponent()
    const layout = computeComponentFrameLayout(component)
    expect(layout.width).toBe(84 + 14 + (600 + NODE_WIDTH) + 14 + 84)
    expect(layout.height).toBe(32 + (80 + 132) + 14 * 2)
    expect(layout.blocks.map((entry) => entry.block.id)).toEqual(['in_x', 'gain', 'out_y'])

    const nestedOuter: ComponentDefinition = {
      ...gainComponent({ id: 'outer', name: '外层组件' }),
      blocks: [
        {
          id: 'in_x',
          type: 'componentInput',
          name: '输入 x',
          position: { x: 0, y: 80 },
          params: { portId: 'x' },
        },
        {
          id: 'nested',
          type: 'component',
          name: '内层分组',
          position: { x: 300, y: 80 },
          params: { componentId: 'gain_group', k: 2 },
        },
        {
          id: 'out_y',
          type: 'componentOutput',
          name: '输出 y',
          position: { x: 1700, y: 80 },
          params: { portId: 'y' },
        },
      ],
      connections: [
        { id: 'c1', from: { blockId: 'in_x', port: 'y' }, to: { blockId: 'nested', port: 'x' } },
        { id: 'c2', from: { blockId: 'nested', port: 'y' }, to: { blockId: 'out_y', port: 'u' } },
      ],
    }
    const outerLayout = computeComponentFrameLayout(nestedOuter, {
      components: [component, nestedOuter],
    })
    const nestedEntry = outerLayout.blocks.find((entry) => entry.block.id === 'nested')
    expect(nestedEntry?.width).toBe(layout.width)
    expect(nestedEntry?.height).toBe(layout.height)
    expect(nestedEntry?.nested?.width).toBe(layout.width)
  })

  it('自动布局把扁平组件当作整体占位，扁平框不与元件或扁平框重叠', () => {
    const component = gainComponent()
    const blocks: BlockInstance[] = [
      constantBlock('src', 3, 0, 0),
      {
        id: 'cg_1',
        type: 'component',
        name: '增益分组',
        position: { x: 100, y: 100 },
        params: { componentId: 'gain_group', k: 2 },
      },
      gainBlock('after', 1, 160, 100),
    ]
    const connections: Connection[] = [
      { id: 'c1', from: { blockId: 'src', port: 'v' }, to: { blockId: 'cg_1', port: 'x' } },
      { id: 'c2', from: { blockId: 'cg_1', port: 'y' }, to: { blockId: 'after', port: 'u' } },
    ]
    // 初始位置下展开分组会与 after 重叠，布局审计应报告
    const before = auditGraphLayout(blocks, connections, '分组测试', {
      components: [component],
      flatMode: true,
    })
    expect(before.some((issue) => issue.kind === 'overlap')).toBe(true)

    const positions = computeAutoLayout(blocks, connections, [component], [], { flatMode: true })
    const placed = blocks.map((block) => ({ ...block, position: positions.get(block.id)! }))
    expect(
      auditGraphLayout(placed, connections, '分组测试', {
        components: [component],
        flatMode: true,
      }),
    ).toEqual([])
    const cgSize = componentBlockSize(blocks[1], [component], { flatMode: true })
    expect(cgSize.layout).toBeDefined()
    const placedCg = placed.find((block) => block.id === 'cg_1')!
    for (const other of placed.filter((block) => block.id !== 'cg_1')) {
      const overlapX =
        Math.min(placedCg.position.x + cgSize.width, other.position.x + NODE_WIDTH) -
          Math.max(placedCg.position.x, other.position.x) >
        0
      const overlapY =
        Math.min(placedCg.position.y + cgSize.height, other.position.y + NODE_HEIGHT) -
          Math.max(placedCg.position.y, other.position.y) >
        0
      expect(overlapX && overlapY, `扁平框与 ${other.id} 重叠`).toBe(false)
    }

    // 两个扁平组件之间也不重叠
    const twoGroups: BlockInstance[] = [
      {
        id: 'cg_1',
        type: 'component',
        name: '增益分组 1',
        position: { x: 0, y: 0 },
        params: { componentId: 'gain_group', k: 2 },
      },
      {
        id: 'cg_2',
        type: 'component',
        name: '增益分组 2',
        position: { x: 100, y: 50 },
        params: { componentId: 'gain_group', k: 2 },
      },
    ]
    const twoPositions = computeAutoLayout(twoGroups, [], [component], [], { flatMode: true })
    const twoPlaced = twoGroups.map((block) => ({
      ...block,
      position: twoPositions.get(block.id)!,
    }))
    expect(
      auditGraphLayout(twoPlaced, [], '双分组', {
        components: [component],
        flatMode: true,
      }),
    ).toEqual([])
  })

  it('组件参数、输入输出在扁平模式下保持可覆盖与正确映射', () => {
    const component = gainComponent()
    const raw = makeProject(
      [component],
      [
        constantBlock('src', 3),
        {
          id: 'cg_1',
          type: 'component',
          name: '增益分组',
          position: { x: 400, y: 0 },
          params: { componentId: 'gain_group', k: 2 },
        },
        gainBlock('after', 1, 1200, 0),
      ],
      [
        { id: 'c1', from: { blockId: 'src', port: 'v' }, to: { blockId: 'cg_1', port: 'x' } },
        { id: 'c2', from: { blockId: 'cg_1', port: 'y' }, to: { blockId: 'after', port: 'u' } },
      ],
      {
        seconds: 0.005,
        metrics: [{ id: 'out', type: 'final', signal: 'after.y', min: 6, max: 6 }],
      },
    )
    const project = decode(raw)
    expect(evaluateProject(project, project.testbench!).passed).toBe(true)

    // 组件实例参数覆盖
    const withParam = decode(
      makeProject(
        [component],
        [
          constantBlock('src', 3),
          {
            id: 'cg_1',
            type: 'component',
            name: '增益分组',
            position: { x: 400, y: 0 },
            params: { componentId: 'gain_group', k: 4 },
          },
          gainBlock('after', 1, 1200, 0),
        ],
        [
          { id: 'c1', from: { blockId: 'src', port: 'v' }, to: { blockId: 'cg_1', port: 'x' } },
          { id: 'c2', from: { blockId: 'cg_1', port: 'y' }, to: { blockId: 'after', port: 'u' } },
        ],
        {
          seconds: 0.005,
          metrics: [{ id: 'out', type: 'final', signal: 'after.y', min: 12, max: 12 }],
        },
      ),
    )
    expect(evaluateProject(withParam, withParam.testbench!).passed).toBe(true)

    // 组件输入未接线时 inputValues 预设值适配
    const withInputValue = decode(
      makeProject(
        [component],
        [
          {
            id: 'cg_1',
            type: 'component',
            name: '增益分组',
            position: { x: 400, y: 0 },
            params: { componentId: 'gain_group', k: 2 },
            inputValues: { x: 5 },
          },
          gainBlock('after', 1, 1200, 0),
        ],
        [{ id: 'c2', from: { blockId: 'cg_1', port: 'y' }, to: { blockId: 'after', port: 'u' } }],
        {
          seconds: 0.005,
          metrics: [{ id: 'out', type: 'final', signal: 'after.y', min: 10, max: 10 }],
        },
      ),
    )
    expect(evaluateProject(withInputValue, withInputValue.testbench!).passed).toBe(true)
  })

  it('组件套组件时参数绑定、输入输出与分组尺寸递归适配', () => {
    const inner = gainComponent({ id: 'inner_gain', name: '内层增益' })
    const outer: ComponentDefinition = {
      id: 'outer_group',
      name: '外层分组',
      description: '',
      inputs: [{ id: 'x', label: '输入 x' }],
      outputs: [{ id: 'y', label: '输出 y' }],
      params: [{ id: 'k', label: '外层增益', kind: 'number', defaultValue: 2 }],
      blocks: [
        {
          id: 'in_x',
          type: 'componentInput',
          name: '输入 x',
          position: { x: 0, y: 80 },
          params: { portId: 'x' },
        },
        {
          id: 'inner_1',
          type: 'component',
          name: '内层增益',
          position: { x: 300, y: 80 },
          params: { componentId: 'inner_gain', k: { $param: 'k' } },
        },
        {
          id: 'out_y',
          type: 'componentOutput',
          name: '输出 y',
          position: { x: 1700, y: 80 },
          params: { portId: 'y' },
        },
      ],
      connections: [
        { id: 'c1', from: { blockId: 'in_x', port: 'y' }, to: { blockId: 'inner_1', port: 'x' } },
        { id: 'c2', from: { blockId: 'inner_1', port: 'y' }, to: { blockId: 'out_y', port: 'u' } },
      ],
    }
    const raw = makeProject(
      [inner, outer],
      [
        constantBlock('src', 3),
        {
          id: 'outer_1',
          type: 'component',
          name: '外层分组',
          position: { x: 400, y: 0 },
          params: { componentId: 'outer_group', k: 4 },
        },
        gainBlock('after', 1, 2600, 0),
      ],
      [
        { id: 'c1', from: { blockId: 'src', port: 'v' }, to: { blockId: 'outer_1', port: 'x' } },
        { id: 'c2', from: { blockId: 'outer_1', port: 'y' }, to: { blockId: 'after', port: 'u' } },
      ],
      {
        seconds: 0.005,
        metrics: [{ id: 'out', type: 'final', signal: 'after.y', min: 12, max: 12 }],
      },
    )
    const project = decode(raw)
    const result = evaluateProject(project, project.testbench!)
    expect(result.passed, JSON.stringify(result.violations)).toBe(true)

    const outerLayout = computeComponentFrameLayout(outer, { components: project.components })
    const innerLayout = computeComponentFrameLayout(inner, { components: project.components })
    const nested = outerLayout.blocks.find((entry) => entry.block.id === 'inner_1')
    expect(nested?.width).toBe(innerLayout.width)
    expect(nested?.height).toBe(innerLayout.height)
    expect(auditProjectLayout(project)).toEqual([])
  })

  it('组件触发输入 __trigger 与完成输出 __done 在扁平模式下语义不变', () => {
    const component = gainComponent()
    const raw = makeProject(
      [component],
      [
        {
          id: 'clk',
          type: 'triggerClock',
          name: '周期触发',
          position: { x: 0, y: 0 },
          params: { period: 10, offset: 0 },
        },
        constantBlock('src', 2, 0, 200),
        {
          id: 'cg_1',
          type: 'component',
          name: '增益分组',
          position: { x: 400, y: 80 },
          params: { componentId: 'gain_group', k: 3 },
        },
        gainBlock('after', 1, 1600, 80),
        {
          id: 'done_data',
          type: 'triggerToData',
          name: '完成脉冲',
          position: { x: 1600, y: 320 },
          params: {},
        },
      ],
      [
        {
          id: 'c_trig',
          from: { blockId: 'clk', port: 'trig' },
          to: { blockId: 'cg_1', port: '__trigger' },
        },
        { id: 'c_in', from: { blockId: 'src', port: 'v' }, to: { blockId: 'cg_1', port: 'x' } },
        { id: 'c_out', from: { blockId: 'cg_1', port: 'y' }, to: { blockId: 'after', port: 'u' } },
        {
          id: 'c_done',
          from: { blockId: 'cg_1', port: '__done' },
          to: { blockId: 'done_data', port: 'trig' },
        },
      ],
      {
        seconds: 0.05,
        metrics: [
          { id: 'out', type: 'final', signal: 'after.y', min: 6, max: 6 },
          { id: 'done_seen', type: 'max', signal: 'done_data.y', min: 1, max: 1 },
        ],
      },
    )
    const project = decode(raw)
    const compilation = compileProject(project)
    expect(compilation.issues.filter((issue) => issue.severity === 'error')).toEqual([])
    expect(compilation.simulation).not.toBeNull()
    expect(compilation.simulation?.blocks.some((block) => block.id === 'cg_1::gain')).toBe(true)
    const result = evaluateProject(project, project.testbench!)
    expect(result.passed, JSON.stringify(result.violations)).toBe(true)
  })
})
