import type { BlockInstance, Connection } from '../schema/project'

/**
 * 找出当前图中被引擎作为反馈回边处理的连线：
 * 对数据/触发连线做 DFS（跳过指向 unitDelay 的输入，与引擎拓扑排序一致），
 * 指向“正在访问中”节点的边即回边，运行时读取上一 tick 快照。
 */
export function detectFeedbackConnectionIds(
  blocks: BlockInstance[],
  connections: Connection[],
): Set<string> {
  const blockById = new Map(blocks.map((block) => [block.id, block]))
  const outgoing = new Map<string, Array<{ connectionId: string; targetId: string }>>()
  for (const connection of connections) {
    const source = blockById.get(connection.from.blockId)
    const target = blockById.get(connection.to.blockId)
    if (!source || !target) {
      continue
    }
    if (target.type === 'unitDelay') {
      continue
    }
    const edges = outgoing.get(source.id) ?? []
    edges.push({ connectionId: connection.id, targetId: target.id })
    outgoing.set(source.id, edges)
  }

  const state = new Map<string, 0 | 1 | 2>()
  const feedback = new Set<string>()
  const visit = (blockId: string): void => {
    const current = state.get(blockId) ?? 0
    if (current !== 0) {
      return
    }
    state.set(blockId, 1)
    for (const edge of outgoing.get(blockId) ?? []) {
      const targetState = state.get(edge.targetId) ?? 0
      if (targetState === 1) {
        feedback.add(edge.connectionId)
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
  return feedback
}
