import { COMPONENT_INPUT_TYPE, COMPONENT_OUTPUT_TYPE } from '../components/definitions'
import type { BlockInstance, Connection } from '../schema/project'
import { NODE_HEIGHT, NODE_WIDTH } from './positions'

/** 自动布局的列通道与行通道。 */
const COLUMN_GAP = 160
const ROW_GAP = 80

interface Position {
  x: number
  y: number
}

/**
 * 轻量分层自动布局：
 * 1. DFS 标记反馈回边，忽略它们得到有向无环图；
 * 2. 按最长路径分层，反馈回边不会把节点无限向右推；
 * 3. 同层节点保持原有纵向顺序，按真实节点足迹居中排布。
 *
 * 返回的坐标只用于写入 `block.position`，不改变仿真语义。
 */
export function computeAutoLayout(
  blocks: BlockInstance[],
  connections: Connection[],
): Map<string, Position> {
  const positions = new Map<string, Position>()
  if (blocks.length === 0) {
    return positions
  }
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

  // 先按当前坐标排序，让自动布局的层内顺序尽量延续用户已有布局。
  const ordered = [...blocks].sort(
    (left, right) =>
      left.position.x - right.position.x ||
      left.position.y - right.position.y ||
      left.id.localeCompare(right.id),
  )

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
  // 极端情况下若仍有残留环（理论上已被回边标记处理），按现有层号处理。
  for (const block of blocks) {
    if (!topo.includes(block.id)) {
      layers.set(block.id, layers.get(block.id) ?? 0)
    }
  }

  // 接口节点始终固定在左右两侧。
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
