import { describe, expect, it } from 'vitest'
import { createEmptyProject, decodeProject, encodeProject } from '../../src/schema/project'
import type { BlockInstance, ComponentDefinition, Connection } from '../../src/schema/project'
import { useProjectStore } from '../../src/store/projectStore'

function block(
  id: string,
  type: string,
  x: number,
  y: number,
  params: Record<string, unknown> = {},
): BlockInstance {
  return {
    id,
    type,
    name: id,
    position: { x, y },
    params,
    trigger: { period: 1, offset: 0, priority: 0 },
  }
}

function connection(
  id: string,
  from: string,
  fromPort: string,
  to: string,
  toPort: string,
): Connection {
  return {
    id,
    from: { blockId: from, port: fromPort },
    to: { blockId: to, port: toPort },
  }
}

function componentFixture(): ComponentDefinition {
  return {
    id: 'memory.component',
    name: '位置记忆组件',
    description: '',
    inputs: [{ id: 'in1', label: 'in' }],
    outputs: [{ id: 'out1', label: 'out' }],
    params: [],
    blocks: [
      block('in', 'componentInput', 0, 10, { portId: 'in1' }),
      block('gain', 'gain', 220, 30, { k: 2 }),
      block('out', 'componentOutput', 440, 50, { portId: 'out1' }),
    ],
    connections: [
      connection('c1', 'in', 'y', 'gain', 'u'),
      connection('c2', 'gain', 'y', 'out', 'u'),
    ],
  }
}

describe('工程节点位置记忆', () => {
  it('保存 / 加载后保留元件、组件、函数和组件内部块坐标', () => {
    const project = createEmptyProject('位置记忆')
    project.blocks = [
      block('gain', 'gain', 12.5, 34.5, { k: 3 }),
      block('fn', 'userFunction', 56, 78, {}),
      block('inst', 'component', 90, 110, { componentId: 'memory.component' }),
    ]
    project.components = [componentFixture()]

    const decoded = decodeProject(encodeProject(project))
    expect(decoded.blocks.find((entry) => entry.id === 'gain')?.position).toEqual({
      x: 12.5,
      y: 34.5,
    })
    expect(decoded.blocks.find((entry) => entry.id === 'fn')?.position).toEqual({ x: 56, y: 78 })
    expect(decoded.blocks.find((entry) => entry.id === 'inst')?.position).toEqual({
      x: 90,
      y: 110,
    })
    const component = decoded.components.find((entry) => entry.id === 'memory.component')
    expect(component?.blocks.find((entry) => entry.id === 'gain')?.position).toEqual({
      x: 220,
      y: 30,
    })
  })

  it('拖动节点后位置随工程保存', () => {
    const project = createEmptyProject('拖动位置')
    project.blocks = [block('gain', 'gain', 0, 0, { k: 2 })]
    useProjectStore.getState().loadProject(project)
    useProjectStore.getState().updateBlockPosition('gain', { x: 123, y: 456 })

    const saved = decodeProject(encodeProject(useProjectStore.getState().project))
    expect(saved.blocks[0].position).toEqual({ x: 123, y: 456 })
  })
})
