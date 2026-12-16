import type { BlockInstance, Connection } from '../schema/project'

export type FeedbackEdgeKind = 'auto' | 'explicit'

export interface FeedbackInput {
  portId: string
  kind: FeedbackEdgeKind
}

/**
 * 找出当前图中属于反馈环的连线：
 * - auto：与引擎拓扑排序一致，DFS 跳过指向 unitDelay 的输入；指向“正在访问中”节点的边
 *   会被引擎自动延迟，运行时读取上一 tick 快照。
 * - explicit：指向 unitDelay 且位于环中的连线；延迟由显式 z⁻¹ 元件承担，不会被引擎再次延迟，
 *   但视觉上仍是反馈回边。前馈延迟线不在环内，不会标记。
 */
export function detectFeedbackEdges(
  blocks: BlockInstance[],
  connections: Connection[],
): Map<string, FeedbackEdgeKind> {
  const blockById = new Map(blocks.map((block) => [block.id, block]))
  const outgoing = new Map<string, Array<{ connectionId: string; targetId: string }>>()
  const fullOutgoing = new Map<string, string[]>()
  const incomingToDelay: Array<{ connectionId: string; sourceId: string; targetId: string }> = []

  for (const connection of connections) {
    const source = blockById.get(connection.from.blockId)
    const target = blockById.get(connection.to.blockId)
    if (!source || !target) {
      continue
    }
    const fullEdges = fullOutgoing.get(source.id) ?? []
    fullEdges.push(target.id)
    fullOutgoing.set(source.id, fullEdges)
    if (target.type === 'unitDelay') {
      incomingToDelay.push({
        connectionId: connection.id,
        sourceId: source.id,
        targetId: target.id,
      })
      continue
    }
    const edges = outgoing.get(source.id) ?? []
    edges.push({ connectionId: connection.id, targetId: target.id })
    outgoing.set(source.id, edges)
  }

  const result = new Map<string, FeedbackEdgeKind>()
  const state = new Map<string, 0 | 1 | 2>()
  const visit = (blockId: string): void => {
    const current = state.get(blockId) ?? 0
    if (current !== 0) {
      return
    }
    state.set(blockId, 1)
    for (const edge of outgoing.get(blockId) ?? []) {
      const targetState = state.get(edge.targetId) ?? 0
      if (targetState === 1) {
        result.set(edge.connectionId, 'auto')
      } else if (targetState === 0) {
        visit(edge.targetId)
      }
    }
    state.set(blockId, 2)
  }
  for (const block of blocks) {
    if ((state.get(block.id) ?? 0) === 0) {
      visit(block.id)
    }
  }

  const reachableCache = new Map<string, Set<string>>()
  const reachableFrom = (start: string): Set<string> => {
    const cached = reachableCache.get(start)
    if (cached) {
      return cached
    }
    const seen = new Set<string>()
    const stack = [...(fullOutgoing.get(start) ?? [])]
    while (stack.length > 0) {
      const current = stack.pop() as string
      if (seen.has(current)) {
        continue
      }
      seen.add(current)
      for (const next of fullOutgoing.get(current) ?? []) {
        if (!seen.has(next)) {
          stack.push(next)
        }
      }
    }
    reachableCache.set(start, seen)
    return seen
  }
  for (const edge of incomingToDelay) {
    if (edge.sourceId === edge.targetId || reachableFrom(edge.targetId).has(edge.sourceId)) {
      result.set(edge.connectionId, 'explicit')
    }
  }

  return result
}

/** 仅返回引擎自动延迟的回边 id。 */
export function detectFeedbackConnectionIds(
  blocks: BlockInstance[],
  connections: Connection[],
): Set<string> {
  const result = new Set<string>()
  for (const [connectionId, kind] of detectFeedbackEdges(blocks, connections)) {
    if (kind === 'auto') {
      result.add(connectionId)
    }
  }
  return result
}
