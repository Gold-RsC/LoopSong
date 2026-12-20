import {
  COMPONENT_BLOCK_TYPE,
  COMPONENT_INPUT_TYPE,
  COMPONENT_OUTPUT_TYPE,
  COMPONENT_TRIGGER_PORT_ID,
  findComponentDefinition,
} from '../components/definitions'
import type { BlockInstance, ComponentDefinition, Connection } from '../schema/project'
import { componentBlockSize, resolveComponentPresentation } from './componentFrame'
import { NODE_HEIGHT, NODE_WIDTH } from './positions'

/** 自动布局的列通道与行通道。 */
const COLUMN_GAP = 160
const ROW_GAP = 80

interface Position {
  x: number
  y: number
}

interface LayoutUnit {
  id: string
  width: number
  height: number
  order: number
  forcedLayer?: 'first' | 'last'
  place: (x: number, y: number) => void
}

function sortBlocks(blocks: BlockInstance[]): BlockInstance[] {
  return [...blocks].sort(
    (left, right) =>
      left.position.x - right.position.x ||
      left.position.y - right.position.y ||
      left.id.localeCompare(right.id),
  )
}

function filterConnections(blocks: BlockInstance[], connections: Connection[]): Connection[] {
  const blockIds = new Set(blocks.map((block) => block.id))
  return connections.filter(
    (connection) =>
      blockIds.has(connection.from.blockId) &&
      blockIds.has(connection.to.blockId) &&
      connection.from.blockId !== connection.to.blockId,
  )
}

function layoutUnits(units: LayoutUnit[], edges: Array<[string, string]>): void {
  if (units.length === 0) {
    return
  }
  const unitById = new Map(units.map((unit) => [unit.id, unit]))
  const ordered = [...units].sort((left, right) => left.order - right.order)
  const outgoing = new Map<string, string[]>()
  for (const unit of units) {
    outgoing.set(unit.id, [])
  }
  for (const [from, to] of edges) {
    const list = outgoing.get(from)
    if (list && !list.includes(to)) {
      list.push(to)
    }
  }

  const state = new Map<string, 0 | 1 | 2>()
  const backEdges = new Set<string>()
  const visit = (unitId: string): void => {
    state.set(unitId, 1)
    for (const target of outgoing.get(unitId) ?? []) {
      const targetState = state.get(target) ?? 0
      if (targetState === 1) {
        backEdges.add(`${unitId}->${target}`)
      } else if (targetState === 0) {
        visit(target)
      }
    }
    state.set(unitId, 2)
  }
  for (const unit of ordered) {
    if ((state.get(unit.id) ?? 0) === 0) {
      visit(unit.id)
    }
  }

  const incoming = new Map<string, number>()
  const forward = new Map<string, string[]>()
  for (const unit of units) {
    incoming.set(unit.id, 0)
    forward.set(unit.id, [])
  }
  for (const [from, to] of edges) {
    if (backEdges.has(`${from}->${to}`)) {
      continue
    }
    const list = forward.get(from)
    if (!list || list.includes(to)) {
      continue
    }
    list.push(to)
    incoming.set(to, (incoming.get(to) ?? 0) + 1)
  }

  const queue = units.filter((unit) => (incoming.get(unit.id) ?? 0) === 0).map((unit) => unit.id)
  const layers = new Map<string, number>()
  for (const unit of units) {
    layers.set(unit.id, 0)
  }
  const visited: string[] = []
  for (let head = 0; head < queue.length; head += 1) {
    const unitId = queue[head]
    visited.push(unitId)
    for (const target of forward.get(unitId) ?? []) {
      layers.set(target, Math.max(layers.get(target) ?? 0, (layers.get(unitId) ?? 0) + 1))
      const remaining = (incoming.get(target) ?? 0) - 1
      incoming.set(target, remaining)
      if (remaining === 0) {
        queue.push(target)
      }
    }
  }
  for (const unit of units) {
    if (!visited.includes(unit.id)) {
      layers.set(unit.id, layers.get(unit.id) ?? 0)
    }
  }

  let maxLayer = 0
  for (const layer of layers.values()) {
    maxLayer = Math.max(maxLayer, layer)
  }
  for (const unit of units) {
    if (unit.forcedLayer === 'first') {
      layers.set(unit.id, 0)
    } else if (unit.forcedLayer === 'last') {
      layers.set(unit.id, maxLayer)
    }
  }

  const byLayer = new Map<number, LayoutUnit[]>()
  for (const unit of ordered) {
    const layer = layers.get(unit.id) ?? 0
    const list = byLayer.get(layer) ?? []
    list.push(unit)
    byLayer.set(layer, list)
  }
  const layerIndexes = [...byLayer.keys()].sort((left, right) => left - right)
  const layerHeights = new Map<number, number>()
  for (const [layerIndex, list] of byLayer) {
    const height =
      list.reduce((sum, unit) => sum + unit.height, 0) + Math.max(0, list.length - 1) * ROW_GAP
    layerHeights.set(layerIndex, height)
  }
  const tallest = Math.max(...layerHeights.values(), 0)
  let left = 0
  for (const layerIndex of layerIndexes) {
    const list = byLayer.get(layerIndex) ?? []
    const layerHeight = layerHeights.get(layerIndex) ?? 0
    const offsetY = Math.round((tallest - layerHeight) / 2)
    let top = offsetY
    let maxWidth = 0
    for (const unit of list) {
      unit.place(left, top)
      top += unit.height + ROW_GAP
      maxWidth = Math.max(maxWidth, unit.width)
    }
    left += maxWidth + COLUMN_GAP
  }
  void unitById
}

/**
 * 轻量分层自动布局：
 * 1. DFS 标记反馈回边，忽略它们得到有向无环图；
 * 2. 按最长路径分层，反馈回边不会把节点无限向右推；
 * 3. 同层节点保持原有纵向顺序，按真实节点足迹居中排布；
 * 4. 以“分组”展现的组件实例按展开框尺寸作为独立布局单元排布，保证组件分组框
 *    不与其它元件 / 其他组件分组框重叠；嵌套组件在框内递归预览，尺寸同样适配。
 *
 * 返回的坐标只用于写入 `block.position`，不改变仿真语义。
 */
export function computeAutoLayout(
  blocks: BlockInstance[],
  connections: Connection[],
  components: ComponentDefinition[] = [],
): Map<string, Position> {
  if (blocks.length === 0) {
    return new Map()
  }
  const ordered = sortBlocks(blocks)
  const orderIndex = new Map(ordered.map((block, index) => [block.id, index]))
  const positions = new Map<string, Position>()
  const units: LayoutUnit[] = []
  const unitByBlock = new Map<string, string>()
  const triggeredIds = new Set(
    connections
      .filter((connection) => connection.to.port === COMPONENT_TRIGGER_PORT_ID)
      .map((connection) => connection.to.blockId),
  )

  for (const block of blocks) {
    const unitId = `block:${block.id}`
    unitByBlock.set(block.id, unitId)
    const size = componentBlockSize(block, components, {
      includeDone: triggeredIds.has(block.id),
    })
    const isGroupComponent = size.layout !== undefined
    const component =
      block.type === COMPONENT_BLOCK_TYPE
        ? findComponentDefinition(
            components,
            typeof block.params.componentId === 'string' ? block.params.componentId : '',
          )
        : undefined
    const forcedLayer =
      component && resolveComponentPresentation(component) === 'group'
        ? undefined
        : block.type === COMPONENT_INPUT_TYPE
          ? 'first'
          : block.type === COMPONENT_OUTPUT_TYPE
            ? 'last'
            : undefined
    units.push({
      id: unitId,
      width: isGroupComponent ? size.width : NODE_WIDTH,
      height: isGroupComponent ? size.height : NODE_HEIGHT,
      order: orderIndex.get(block.id) ?? 0,
      ...(forcedLayer ? { forcedLayer } : {}),
      place: (x, y) => {
        positions.set(block.id, { x, y })
      },
    })
  }

  const edges: Array<[string, string]> = []
  const seenEdges = new Set<string>()
  for (const connection of filterConnections(blocks, connections)) {
    const fromUnit = unitByBlock.get(connection.from.blockId)
    const toUnit = unitByBlock.get(connection.to.blockId)
    if (!fromUnit || !toUnit || fromUnit === toUnit) {
      continue
    }
    const key = `${fromUnit}->${toUnit}`
    if (!seenEdges.has(key)) {
      seenEdges.add(key)
      edges.push([fromUnit, toUnit])
    }
  }
  layoutUnits(units, edges)
  return positions
}
