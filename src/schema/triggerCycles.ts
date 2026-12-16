import type { BlockInstance, Connection } from './project'
import { COMPONENT_TRIGGER_PORT_ID, hasTriggerConnection } from './ports'

export interface TriggerDependencyCycle {
  /** 环上第一条触发依赖边（用于错误定位）。 */
  triggerConnectionId: string
  /** 环上的全部连线 id。 */
  connectionIds: string[]
}

interface Edge {
  connectionId: string
  fromId: string
  toId: string
  trigger: boolean
}

/**
 * 找出“包含触发依赖边”的有向环。
 *
 * - 触发依赖边 = 信号语义为 trigger 的连线（含 `__done → __trigger`、
 *   触发源 → `__trigger`、经组件触发端口的触发信号等）；
 * - 纯数据 / bool 反馈环允许由引擎自动延迟一拍，不在结果中；
 * - 指向 unitDelay 的非触发输入由显式 z⁻¹ 断开，不参与组合环判断；
 *   指向 unitDelay 的触发依赖边仍然参与（触发不允许回边）。
 */
export function findTriggerDependencyCycles(
  blocks: BlockInstance[],
  connections: Connection[],
  triggerConnectionIds: ReadonlySet<string>,
): TriggerDependencyCycle[] {
  const blockById = new Map(blocks.map((block) => [block.id, block]))
  const edges: Edge[] = []
  for (const connection of connections) {
    const source = blockById.get(connection.from.blockId)
    const target = blockById.get(connection.to.blockId)
    if (!source || !target) {
      continue
    }
    const trigger = triggerConnectionIds.has(connection.id)
    if (target.type === 'unitDelay' && !trigger) {
      continue
    }
    edges.push({
      connectionId: connection.id,
      fromId: source.id,
      toId: target.id,
      trigger,
    })
  }
  const outgoing = new Map<string, Edge[]>()
  for (const edge of edges) {
    const list = outgoing.get(edge.fromId) ?? []
    list.push(edge)
    outgoing.set(edge.fromId, list)
  }

  const state = new Map<string, 0 | 1 | 2>()
  const nodeStack: string[] = []
  const edgeStack: Edge[] = []
  const reported = new Set<string>()
  const cycles: TriggerDependencyCycle[] = []

  const visit = (nodeId: string): void => {
    state.set(nodeId, 1)
    nodeStack.push(nodeId)
    for (const edge of outgoing.get(nodeId) ?? []) {
      const targetState = state.get(edge.toId) ?? 0
      if (targetState === 1) {
        const start = nodeStack.indexOf(edge.toId)
        const cycleEdges = start >= 0 ? [...edgeStack.slice(start), edge] : [edge]
        const triggerEdge = cycleEdges.find((entry) => entry.trigger)
        if (triggerEdge && !reported.has(triggerEdge.connectionId)) {
          reported.add(triggerEdge.connectionId)
          cycles.push({
            triggerConnectionId: triggerEdge.connectionId,
            connectionIds: cycleEdges.map((entry) => entry.connectionId),
          })
        }
      } else if (targetState === 0) {
        edgeStack.push(edge)
        visit(edge.toId)
        edgeStack.pop()
      }
    }
    nodeStack.pop()
    state.set(nodeId, 2)
  }

  for (const block of blocks) {
    if ((state.get(block.id) ?? 0) === 0) {
      visit(block.id)
    }
  }
  return cycles
}

/** 用于界面连线预检：加入候选连线后是否产生触发依赖环。 */
export function wouldCreateTriggerCycle(
  blocks: BlockInstance[],
  connections: Connection[],
  triggerConnectionIds: ReadonlySet<string>,
  candidate: Connection,
  candidateIsTrigger: boolean,
): boolean {
  const nextTriggerIds = new Set(triggerConnectionIds)
  if (candidateIsTrigger) {
    nextTriggerIds.add(candidate.id)
  }
  return findTriggerDependencyCycles(blocks, [...connections, candidate], nextTriggerIds).length > 0
}

/**
 * 当删去某个节点的 `__trigger` 连接后，其 `__done` 输出已不存在，
 * 返回所有依赖该输出而失效的下游连接 id。用于界面自动清理。
 */
export function invalidDoneConnectionsAfterTriggerRemoval(
  connections: Connection[],
  triggerConnection: Connection,
): string[] {
  if (triggerConnection.to.port !== COMPONENT_TRIGGER_PORT_ID) {
    return []
  }
  const sourceId = triggerConnection.to.blockId
  const remaining = connections.filter((connection) => connection.id !== triggerConnection.id)
  if (hasTriggerConnection(sourceId, remaining)) {
    return []
  }
  return remaining
    .filter(
      (connection) => connection.from.blockId === sourceId && connection.from.port === '__done',
    )
    .map((connection) => connection.id)
}
