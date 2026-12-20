import { COMPONENT_INPUT_TYPE, COMPONENT_OUTPUT_TYPE } from '../components/definitions'
import type { BlockInstance, Connection, ProjectGroup } from '../schema/project'
import { computeGroupBounds } from './groups'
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

/**
 * 基础分层布局：忽略反馈回边后按最长路径分层，同层按原纵向顺序排布。
 * 未分组工程与分组内部布局都使用这一套规则。
 */
function layoutBlocksInColumns(
  blocks: BlockInstance[],
  connections: Connection[],
): Map<string, Position> {
  const positions = new Map<string, Position>()
  if (blocks.length === 0) {
    return positions
  }
  const ordered = sortBlocks(blocks)
  const blockIds = new Set(blocks.map((block) => block.id))
  const outgoing = new Map<string, Connection[]>()
  for (const block of blocks) {
    outgoing.set(block.id, [])
  }
  for (const connection of connections) {
    if (
      !blockIds.has(connection.from.blockId) ||
      !blockIds.has(connection.to.blockId) ||
      connection.from.blockId === connection.to.blockId
    ) {
      continue
    }
    outgoing.get(connection.from.blockId)?.push(connection)
  }

  const state = new Map<string, 0 | 1 | 2>()
  const backEdges = new Set<string>()
  const visit = (blockId: string): void => {
    state.set(blockId, 1)
    for (const connection of outgoing.get(blockId) ?? []) {
      const target = connection.to.blockId
      const targetState = state.get(target) ?? 0
      if (targetState === 1) {
        backEdges.add(connection.id)
      } else if (targetState === 0) {
        visit(target)
      }
    }
    state.set(blockId, 2)
  }
  for (const block of ordered) {
    if ((state.get(block.id) ?? 0) === 0) {
      visit(block.id)
    }
  }

  const forwardIncoming = new Map<string, number>()
  const forwardOutgoing = new Map<string, Connection[]>()
  for (const block of blocks) {
    forwardIncoming.set(block.id, 0)
    forwardOutgoing.set(block.id, [])
  }
  for (const connection of connections) {
    if (
      backEdges.has(connection.id) ||
      !blockIds.has(connection.from.blockId) ||
      !blockIds.has(connection.to.blockId) ||
      connection.from.blockId === connection.to.blockId
    ) {
      continue
    }
    forwardIncoming.set(
      connection.to.blockId,
      (forwardIncoming.get(connection.to.blockId) ?? 0) + 1,
    )
    forwardOutgoing.get(connection.from.blockId)?.push(connection)
  }

  const queue = blocks
    .filter((block) => (forwardIncoming.get(block.id) ?? 0) === 0)
    .map((block) => block.id)
  const layers = new Map<string, number>()
  for (const block of blocks) {
    layers.set(block.id, 0)
  }
  const topo: string[] = []
  for (let head = 0; head < queue.length; head += 1) {
    const blockId = queue[head]
    topo.push(blockId)
    for (const connection of forwardOutgoing.get(blockId) ?? []) {
      const target = connection.to.blockId
      layers.set(target, Math.max(layers.get(target) ?? 0, (layers.get(blockId) ?? 0) + 1))
      const remaining = (forwardIncoming.get(target) ?? 0) - 1
      forwardIncoming.set(target, remaining)
      if (remaining === 0) {
        queue.push(target)
      }
    }
  }
  for (const block of blocks) {
    if (!topo.includes(block.id)) {
      layers.set(block.id, layers.get(block.id) ?? 0)
    }
  }

  let maxLayer = 0
  for (const layer of layers.values()) {
    maxLayer = Math.max(maxLayer, layer)
  }
  for (const block of blocks) {
    if (block.type === COMPONENT_INPUT_TYPE) {
      layers.set(block.id, 0)
    } else if (block.type === COMPONENT_OUTPUT_TYPE) {
      layers.set(block.id, maxLayer)
    }
  }

  const byLayer = new Map<number, BlockInstance[]>()
  for (const block of ordered) {
    const layer = layers.get(block.id) ?? 0
    const list = byLayer.get(layer) ?? []
    list.push(block)
    byLayer.set(layer, list)
  }
  const layerIndexes = [...byLayer.keys()].sort((left, right) => left - right)
  const rowPitch = NODE_HEIGHT + ROW_GAP
  const columnPitch = NODE_WIDTH + COLUMN_GAP
  const tallest = Math.max(
    ...[...byLayer.values()].map((list) => list.length * rowPitch - ROW_GAP),
    0,
  )

  for (const layerIndex of layerIndexes) {
    const list = byLayer.get(layerIndex) ?? []
    const offsetY = Math.round((tallest - (list.length * rowPitch - ROW_GAP)) / 2)
    list.forEach((block, index) => {
      positions.set(block.id, {
        x: layerIndex * columnPitch,
        y: offsetY + index * rowPitch,
      })
    })
  }
  return positions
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
 * 4. 存在分组时先把每个分组（及其成员）视为一个布局单元，再按单元分层排布，
 *    保证分组区域不与未归属元件或其他分组重叠。
 *
 * 返回的坐标只用于写入 `block.position`，不改变仿真语义。
 */
export function computeAutoLayout(
  blocks: BlockInstance[],
  connections: Connection[],
  groups: ProjectGroup[] = [],
): Map<string, Position> {
  if (blocks.length === 0) {
    return new Map()
  }
  const declaredGroups = new Map(groups.map((group) => [group.id, group]))
  const groupMembers = new Map<string, BlockInstance[]>()
  for (const block of blocks) {
    if (block.group && declaredGroups.has(block.group)) {
      const list = groupMembers.get(block.group) ?? []
      list.push(block)
      groupMembers.set(block.group, list)
    }
  }
  const activeGroups = [...groupMembers.entries()]
    .filter(([, members]) => members.length > 0)
    .map(([groupId, members]) => ({ group: declaredGroups.get(groupId)!, members }))

  if (activeGroups.length === 0) {
    return layoutBlocksInColumns(blocks, connections)
  }

  const ordered = sortBlocks(blocks)
  const orderIndex = new Map(ordered.map((block, index) => [block.id, index]))
  const groupOfBlock = new Map<string, string>()
  for (const { group, members } of activeGroups) {
    for (const member of members) {
      groupOfBlock.set(member.id, group.id)
    }
  }

  const positions = new Map<string, Position>()
  const units: LayoutUnit[] = []
  const unitByBlock = new Map<string, string>()

  for (const { group, members } of activeGroups) {
    const internal = layoutBlocksInColumns(members, connections)
    const positionedMembers = members.map((member) => ({
      ...member,
      position: internal.get(member.id) ?? { x: 0, y: 0 },
    }))
    const [bounds] = computeGroupBounds([group], positionedMembers)
    if (!bounds) {
      continue
    }
    const unitId = `group:${group.id}`
    const width = bounds.box.right - bounds.box.left
    const height = bounds.box.bottom - bounds.box.top
    const relative = new Map(
      positionedMembers.map((member) => [
        member.id,
        {
          x: member.position.x - bounds.box.left,
          y: member.position.y - bounds.box.top,
        },
      ]),
    )
    for (const member of members) {
      unitByBlock.set(member.id, unitId)
    }
    units.push({
      id: unitId,
      width,
      height,
      order: Math.min(...members.map((member) => orderIndex.get(member.id) ?? 0)),
      place: (x, y) => {
        for (const member of members) {
          const offset = relative.get(member.id)
          if (offset) {
            positions.set(member.id, { x: x + offset.x, y: y + offset.y })
          }
        }
      },
    })
  }

  for (const block of blocks) {
    if (groupOfBlock.has(block.id)) {
      continue
    }
    const unitId = `block:${block.id}`
    unitByBlock.set(block.id, unitId)
    const forcedLayer =
      block.type === COMPONENT_INPUT_TYPE
        ? 'first'
        : block.type === COMPONENT_OUTPUT_TYPE
          ? 'last'
          : undefined
    units.push({
      id: unitId,
      width: NODE_WIDTH,
      height: NODE_HEIGHT,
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
