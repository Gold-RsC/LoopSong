import { isForcedConstexprType, PROBE_BLOCK_TYPE } from '../blocks/catalog'
import {
  COMPONENT_BLOCK_TYPE,
  COMPONENT_INPUT_TYPE,
  COMPONENT_OUTPUT_TYPE,
  COMPONENT_PARAM_TYPE,
  COMPONENT_TRIGGER_PORT_ID,
} from '../components/definitions'
import { analyzeConstantBlocks } from '../engine/constexpr'
import {
  getOrderEdges,
  getOrderPolicy,
  type BlockInstance,
  type ComponentDefinition,
  type Connection,
  type OrderEdge,
  type OrderPolicy,
  type Project,
} from './project'

export type OrderIssueSeverity = 'error' | 'warning'

export interface OrderAuditIssue {
  severity: OrderIssueSeverity
  code: string
  scope: 'project' | 'component'
  componentId?: string
  scopeLabel: string
  orderEdgeId?: string
  blockIds?: string[]
  message: string
}

export interface OrderAmbiguity {
  ready: string[]
  message: string
}

export interface OrderPhaseReport {
  phase: 'constexpr' | 'scheduled'
  nodes: string[]
  unique: boolean
  order: string[]
  ambiguities: OrderAmbiguity[]
}

export interface OrderGraphReport {
  scope: 'project' | 'component'
  componentId: string | null
  name: string
  orderEdges: OrderEdge[]
  unique: boolean
  phases: OrderPhaseReport[]
  issues: OrderAuditIssue[]
}

export interface OrderAuditResult {
  policy: OrderPolicy
  ok: boolean
  graphs: OrderGraphReport[]
  issues: OrderAuditIssue[]
}

interface PrecedenceEdge {
  from: string
  to: string
  strict: boolean
  connectionId?: string
  orderEdgeId?: string
}

const NON_ORDERABLE_TYPES = new Set<string>([
  COMPONENT_BLOCK_TYPE,
  COMPONENT_INPUT_TYPE,
  COMPONENT_OUTPUT_TYPE,
  COMPONENT_PARAM_TYPE,
  'scope',
  PROBE_BLOCK_TYPE,
])

/** stage 调度中不产生实际计算语义的块：仅接口 / 观测块，不参与严格唯一性判定。 */
const NON_PHASE_TYPES = new Set<string>([
  COMPONENT_INPUT_TYPE,
  COMPONENT_OUTPUT_TYPE,
  COMPONENT_PARAM_TYPE,
  'scope',
  PROBE_BLOCK_TYPE,
])

export const ORDER_SOURCE_HANDLE = '__order_out'
export const ORDER_TARGET_HANDLE = '__order_in'
export const ORDER_EDGE_UI_PREFIX = 'order:'

export function isOrderableBlockType(type: string): boolean {
  return !NON_ORDERABLE_TYPES.has(type)
}

function isPhaseBlockType(type: string): boolean {
  return !NON_PHASE_TYPES.has(type)
}

function blockLabel(block: BlockInstance | undefined, id: string): string {
  return block ? `${block.name}（${block.id}）` : `「${id}」`
}

function findPath(
  adjacency: Map<string, string[]>,
  start: string,
  goal: string,
): string[] | null {
  if (start === goal) {
    return [start]
  }
  const queue = [start]
  const parent = new Map<string, string | null>([[start, null]])
  for (let index = 0; index < queue.length; index += 1) {
    const current = queue[index]
    if (!current) {
      continue
    }
    for (const next of adjacency.get(current) ?? []) {
      if (parent.has(next)) {
        continue
      }
      parent.set(next, current)
      if (next === goal) {
        const path: string[] = []
        let cursor: string | null = goal
        while (cursor !== null) {
          path.push(cursor)
          cursor = parent.get(cursor) ?? null
        }
        return path.reverse()
      }
      queue.push(next)
    }
  }
  return null
}

function phaseConstexprIds(
  blocks: BlockInstance[],
  connections: Connection[],
  components: ComponentDefinition[],
): Set<string> {
  const constantIds = analyzeConstantBlocks(blocks, connections, components, {
    abstractComponentInputs: false,
  })
  const folded = new Set<string>()
  for (const block of blocks) {
    if (
      constantIds.has(block.id) &&
      (isForcedConstexprType(block.type) || block.constexpr === true)
    ) {
      folded.add(block.id)
    }
  }
  return folded
}

function buildPhaseEdges(
  phaseIds: Set<string>,
  blockById: Map<string, BlockInstance>,
  connections: Connection[],
  orderEdges: OrderEdge[],
): PrecedenceEdge[] {
  const edges: PrecedenceEdge[] = []
  for (const connection of connections) {
    const sourceId = connection.from.blockId
    const targetId = connection.to.blockId
    if (!phaseIds.has(sourceId) || !phaseIds.has(targetId) || sourceId === targetId) {
      continue
    }
    const targetBlock = blockById.get(targetId)
    // 与 markTopology 一致：指向 unitDelay 的输入不参与组合拓扑排序。
    if (targetBlock?.type === 'unitDelay') {
      continue
    }
    edges.push({
      from: sourceId,
      to: targetId,
      strict: connection.to.port === COMPONENT_TRIGGER_PORT_ID,
      connectionId: connection.id,
    })
  }
  for (const edge of orderEdges) {
    if (phaseIds.has(edge.from) && phaseIds.has(edge.to) && edge.from !== edge.to) {
      edges.push({ from: edge.from, to: edge.to, strict: true, orderEdgeId: edge.id })
    }
  }
  return edges
}

function breakDataFeedback(
  nodes: string[],
  edges: PrecedenceEdge[],
): { forward: PrecedenceEdge[]; strictCycle: PrecedenceEdge | null } {
  const nodeSet = new Set(nodes)
  const outgoing = new Map<string, PrecedenceEdge[]>()
  for (const node of nodes) {
    outgoing.set(node, [])
  }
  for (const edge of edges) {
    if (!nodeSet.has(edge.from) || !nodeSet.has(edge.to)) {
      continue
    }
    outgoing.get(edge.from)?.push(edge)
  }
  const state = new Map<string, 0 | 1 | 2>()
  const forward: PrecedenceEdge[] = []
  let strictCycle: PrecedenceEdge | null = null

  const visit = (node: string): void => {
    state.set(node, 1)
    for (const edge of outgoing.get(node) ?? []) {
      const targetState = state.get(edge.to) ?? 0
      if (targetState === 1) {
        if (edge.strict) {
          if (!strictCycle) {
            strictCycle = edge
          }
          continue
        }
        // 纯数据反馈回边：由引擎延迟一拍，不参与当前 tick 的组合拓扑排序。
        continue
      }
      forward.push(edge)
      if (targetState === 0) {
        visit(edge.to)
      }
    }
    state.set(node, 2)
  }

  for (const node of nodes) {
    if ((state.get(node) ?? 0) === 0) {
      visit(node)
    }
  }
  return { forward, strictCycle }
}

function analyzePhase(
  phase: 'constexpr' | 'scheduled',
  nodes: string[],
  edges: PrecedenceEdge[],
): OrderPhaseReport {
  const nodeOrder = new Map(nodes.map((id, index) => [id, index]))
  const { forward, strictCycle } = breakDataFeedback(nodes, edges)
  if (strictCycle) {
    return {
      phase,
      nodes,
      unique: false,
      order: [],
      ambiguities: [
        {
          ready: [strictCycle.from, strictCycle.to],
          message: `顺序依赖形成环路：${strictCycle.from} → ${strictCycle.to}`,
        },
      ],
    }
  }
  const forwardAdj = new Map<string, string[]>()
  const indegree = new Map<string, number>()
  for (const node of nodes) {
    forwardAdj.set(node, [])
    indegree.set(node, 0)
  }
  const seen = new Set<string>()
  for (const edge of forward) {
    const key = `${edge.from}\u0000${edge.to}`
    if (seen.has(key)) {
      continue
    }
    seen.add(key)
    forwardAdj.get(edge.from)?.push(edge.to)
    indegree.set(edge.to, (indegree.get(edge.to) ?? 0) + 1)
  }
  const ready = nodes.filter((node) => (indegree.get(node) ?? 0) === 0)
  const order: string[] = []
  const ambiguities: OrderAmbiguity[] = []
  const processed = new Set<string>()
  while (ready.length > 0) {
    ready.sort((left, right) => (nodeOrder.get(left) ?? 0) - (nodeOrder.get(right) ?? 0))
    if (ready.length > 1) {
      const candidates = [...ready]
      ambiguities.push({
        ready: candidates,
        message: `存在并列可执行节点：${candidates.join('、')}`,
      })
    }
    const next = ready.shift()
    if (!next) {
      break
    }
    processed.add(next)
    order.push(next)
    for (const target of forwardAdj.get(next) ?? []) {
      const degree = (indegree.get(target) ?? 0) - 1
      indegree.set(target, degree)
      if (degree === 0 && !processed.has(target)) {
        ready.push(target)
      }
    }
  }
  if (processed.size < nodes.length && ambiguities.length === 0) {
    const remaining = nodes.filter((node) => !processed.has(node))
    ambiguities.push({
      ready: remaining,
      message: `剩余节点形成依赖环：${remaining.join('、')}`,
    })
  }
  return {
    phase,
    nodes,
    unique: ambiguities.length === 0 && processed.size === nodes.length,
    order,
    ambiguities,
  }
}

interface GraphInput {
  blocks: BlockInstance[]
  connections: Connection[]
  orderEdges: OrderEdge[]
  components: ComponentDefinition[]
  scope: 'project' | 'component'
  componentId: string | null
  name: string
  scopeLabel: string
  policy: OrderPolicy
}

function analyzeGraph(input: GraphInput): OrderGraphReport {
  const { blocks, connections, orderEdges, components, scope, componentId, policy, scopeLabel } =
    input
  const issues: OrderAuditIssue[] = []
  const blockById = new Map(blocks.map((block) => [block.id, block]))
  const push = (issue: Omit<OrderAuditIssue, 'scope' | 'componentId' | 'scopeLabel'>): void => {
    issues.push({
      ...issue,
      scope,
      ...(componentId ? { componentId } : {}),
      scopeLabel,
    })
  }

  const seenIds = new Set<string>()
  const seenPairs = new Set<string>()
  const validEdges: OrderEdge[] = []
  for (const edge of orderEdges) {
    if (seenIds.has(edge.id)) {
      push({
        severity: 'error',
        code: 'order-duplicate-id',
        orderEdgeId: edge.id,
        message: `重复的顺序连线 id：${edge.id}`,
      })
      continue
    }
    seenIds.add(edge.id)
    const fromBlock = blockById.get(edge.from)
    const toBlock = blockById.get(edge.to)
    if (!fromBlock || !toBlock) {
      push({
        severity: 'error',
        code: 'order-endpoint-missing',
        orderEdgeId: edge.id,
        message: `顺序连线 ${edge.id} 的${!fromBlock ? '源' : '目标'}元件不存在`,
      })
      continue
    }
    if (edge.from === edge.to) {
      push({
        severity: 'error',
        code: 'order-self-loop',
        orderEdgeId: edge.id,
        blockIds: [edge.from],
        message: `顺序连线 ${edge.id} 不能连接节点自身`,
      })
      continue
    }
    const pairKey = `${edge.from}\u0000${edge.to}`
    if (seenPairs.has(pairKey)) {
      push({
        severity: 'error',
        code: 'order-duplicate-edge',
        orderEdgeId: edge.id,
        blockIds: [edge.from, edge.to],
        message: `顺序连线从 ${blockLabel(fromBlock, edge.from)} 到 ${blockLabel(toBlock, edge.to)} 重复`,
      })
      continue
    }
    seenPairs.add(pairKey)
    if (NON_ORDERABLE_TYPES.has(fromBlock.type) || NON_ORDERABLE_TYPES.has(toBlock.type)) {
      const bad = NON_ORDERABLE_TYPES.has(fromBlock.type) ? fromBlock : toBlock
      push({
        severity: 'error',
        code: 'order-endpoint-unsupported',
        orderEdgeId: edge.id,
        blockIds: [bad.id],
        message: `顺序连线 ${edge.id} 的端点 ${blockLabel(bad, bad.id)} 不支持顺序约束`,
      })
      continue
    }
    validEdges.push(edge)
  }

  const phaseIds = new Set(
    blocks.filter((block) => isPhaseBlockType(block.type)).map((block) => block.id),
  )
  const folded = phaseConstexprIds(blocks, connections, components)
  const constexprIds = new Set(
    [...folded].filter((id) => phaseIds.has(id)),
  )
  const scheduledIds = new Set(
    [...phaseIds].filter((id) => !constexprIds.has(id)),
  )

  const constexprOrderEdges: OrderEdge[] = []
  const scheduledOrderEdges: OrderEdge[] = []
  for (const edge of validEdges) {
    const fromConst = constexprIds.has(edge.from)
    const toConst = constexprIds.has(edge.to)
    if (fromConst && toConst) {
      constexprOrderEdges.push(edge)
    } else if (!fromConst && !toConst) {
      scheduledOrderEdges.push(edge)
    } else if (fromConst && !toConst) {
      push({
        severity: 'warning',
        code: 'order-cross-phase-redundant',
        orderEdgeId: edge.id,
        blockIds: [edge.from, edge.to],
        message: `顺序连线 ${edge.id} 冗余：constexpr 阶段已天然先于逐拍调度`,
      })
    } else {
      push({
        severity: 'error',
        code: 'order-backward-from-scheduled-to-constexpr',
        orderEdgeId: edge.id,
        blockIds: [edge.from, edge.to],
        message: `顺序连线 ${edge.id} 无效：目标 ${blockLabel(blockById.get(edge.to), edge.to)} 为 constexpr 阶段节点，不能排在逐拍节点 ${blockLabel(blockById.get(edge.from), edge.from)} 之后`,
      })
    }
  }

  const phaseEdges = new Map<string, PrecedenceEdge[]>([
    ['constexpr', buildPhaseEdges(constexprIds, blockById, connections, constexprOrderEdges)],
    ['scheduled', buildPhaseEdges(scheduledIds, blockById, connections, scheduledOrderEdges)],
  ])

  // 顺序连线环路检查：含顺序边的有效调度图不得成环；纯数据反馈环不受影响。
  for (const [phase, phaseNodes] of [
    ['constexpr', [...constexprIds]],
    ['scheduled', [...scheduledIds]],
  ] as const) {
    const phaseEdge = phaseEdges.get(phase) ?? []
    const edgeSet = new Set(phaseNodes)
    const adjacency = new Map<string, string[]>()
    for (const node of phaseNodes) {
      adjacency.set(node, [])
    }
    for (const edge of phaseEdge) {
      if (!edgeSet.has(edge.from) || !edgeSet.has(edge.to)) {
        continue
      }
      adjacency.get(edge.from)?.push(edge.to)
    }
    const phaseOrderEdges = phase === 'constexpr' ? constexprOrderEdges : scheduledOrderEdges
    for (const edge of phaseOrderEdges) {
      const path = findPath(adjacency, edge.to, edge.from)
      if (!path) {
        continue
      }
      const fullPath = [edge.from, ...path]
      push({
        severity: 'error',
        code: 'order-cycle',
        orderEdgeId: edge.id,
        blockIds: fullPath,
        message: `顺序约束不能形成环路：${fullPath.join(' → ')}`,
      })
    }
  }

  // 冗余顺序连线提示：同阶段已有其他依赖能推出 from → to 时给出提示。
  for (const [phase, phaseOrderEdges] of [
    ['constexpr', constexprOrderEdges],
    ['scheduled', scheduledOrderEdges],
  ] as const) {
    const phaseEdge = phaseEdges.get(phase) ?? []
    for (const orderEdge of phaseOrderEdges) {
      const adjacency = new Map<string, string[]>()
      for (const node of phase === 'constexpr' ? constexprIds : scheduledIds) {
        adjacency.set(node, [])
      }
      for (const edge of phaseEdge) {
        if (edge.orderEdgeId === orderEdge.id) {
          continue
        }
        adjacency.get(edge.from)?.push(edge.to)
      }
      const path = findPath(adjacency, orderEdge.from, orderEdge.to)
      if (path) {
        push({
          severity: 'warning',
          code: 'order-redundant',
          orderEdgeId: orderEdge.id,
          blockIds: [orderEdge.from, orderEdge.to],
          message: `顺序连线 ${orderEdge.id} 冗余：既有依赖已保证 ${blockLabel(blockById.get(orderEdge.from), orderEdge.from)} 先于 ${blockLabel(blockById.get(orderEdge.to), orderEdge.to)}，可删除该顺序约束`,
        })
      }
    }
  }

  const phases: OrderPhaseReport[] = [
    analyzePhase(
      'constexpr',
      blocks
        .filter((block) => constexprIds.has(block.id))
        .map((block) => block.id),
      phaseEdges.get('constexpr') ?? [],
    ),
    analyzePhase(
      'scheduled',
      blocks
        .filter((block) => scheduledIds.has(block.id))
        .map((block) => block.id),
      phaseEdges.get('scheduled') ?? [],
    ),
  ]

  for (const phase of phases) {
    for (const ambiguity of phase.ambiguities) {
      if (ambiguity.message.startsWith('顺序依赖形成环路') || ambiguity.message.startsWith('剩余节点形成依赖环')) {
        push({
          severity: 'error',
          code: 'order-cycle',
          blockIds: ambiguity.ready,
          message: `顺序约束不能形成环路：${ambiguity.ready.join('、')}`,
        })
        continue
      }
      if (policy === 'strict') {
        const labels = ambiguity.ready
          .map((id) => blockLabel(blockById.get(id), id))
          .join('、')
        push({
          severity: 'error',
          code: 'order-ambiguous',
          blockIds: ambiguity.ready,
          message: `严判失败：${scopeLabel}（${phase.phase === 'constexpr' ? 'constexpr 阶段' : '逐拍调度阶段'}）存在并列可执行节点 ${labels}，无法确定唯一执行顺序；请添加顺序连线或调整依赖，或切换为松判`,
        })
      }
    }
  }

  return {
    scope,
    componentId,
    name: scopeLabel,
    orderEdges,
    unique: phases.every((phase) => phase.unique),
    phases,
    issues,
  }
}

export function auditProjectOrder(
  project: Project,
  options: { policy?: OrderPolicy } = {},
): OrderAuditResult {
  const policy = options.policy ?? getOrderPolicy(project)
  const graphs: OrderGraphReport[] = []
  const projectGraph = analyzeGraph({
    blocks: project.blocks,
    connections: project.connections,
    orderEdges: getOrderEdges(project),
    components: project.components,
    scope: 'project',
    componentId: null,
    name: project.meta.name,
    scopeLabel: `工程「${project.meta.name}」`,
    policy,
  })
  graphs.push(projectGraph)
  for (const component of project.components) {
    if (component.id.startsWith('builtin.')) {
      continue
    }
    graphs.push(
      analyzeGraph({
        blocks: component.blocks,
        connections: component.connections,
        orderEdges: getOrderEdges(component),
        components: project.components,
        scope: 'component',
        componentId: component.id,
        name: component.name,
        scopeLabel: `组件「${component.name}」`,
        policy,
      }),
    )
  }
  const issues = graphs.flatMap((graph) => graph.issues)
  return {
    policy,
    ok: !issues.some((issue) => issue.severity === 'error'),
    graphs,
    issues,
  }
}

export function validateOrderEdges(project: Project, issues: Array<{
  severity: OrderIssueSeverity
  message: string
  blockId?: string
  code?: string
  blockIds?: string[]
}>): void {
  const result = auditProjectOrder(project)
  for (const issue of result.issues) {
    issues.push({
      severity: issue.severity,
      message: issue.message,
      ...(issue.blockIds?.[0] ? { blockId: issue.blockIds[0] } : {}),
      code: issue.code,
      ...(issue.blockIds ? { blockIds: issue.blockIds } : {}),
    })
  }
}


/**
 * 画布连线预检：判断在当前图新增 from → to 顺序连线是否合法。
 * 返回 null 表示允许；否则返回可直接提示用户的原因。
 */
export function checkOrderEdgeCandidate(
  blocks: BlockInstance[],
  connections: Connection[],
  orderEdges: OrderEdge[],
  components: ComponentDefinition[],
  fromId: string,
  toId: string,
): string | null {
  if (fromId === toId) {
    return '顺序约束不能连接节点自身'
  }
  const fromBlock = blocks.find((block) => block.id === fromId)
  const toBlock = blocks.find((block) => block.id === toId)
  if (!fromBlock || !toBlock) {
    return '顺序约束的端点元件不存在'
  }
  if (!isOrderableBlockType(fromBlock.type) || !isOrderableBlockType(toBlock.type)) {
    return '组件实例、示波器、数显笔与组件接口块不支持顺序约束'
  }
  if (orderEdges.some((edge) => edge.from === fromId && edge.to === toId)) {
    return '这两个节点之间已存在相同方向的顺序约束'
  }
  const folded = phaseConstexprIds(blocks, connections, components)
  const fromFolded = folded.has(fromId)
  const toFolded = folded.has(toId)
  if (!fromFolded && toFolded) {
    return 'constexpr 节点不参与逐拍调度，不能排在普通调度节点之后'
  }
  if (fromFolded !== toFolded) {
    return null
  }
  const phaseIds = new Set(
    blocks
      .filter((block) => isPhaseBlockType(block.type) && folded.has(block.id) === fromFolded)
      .map((block) => block.id),
  )
  phaseIds.add(fromId)
  phaseIds.add(toId)
  const blockById = new Map(blocks.map((block) => [block.id, block]))
  const candidateEdges = [
    ...orderEdges.filter((edge) => edge.from !== fromId || edge.to !== toId),
    { id: '__candidate__', from: fromId, to: toId },
  ]
  const edges = buildPhaseEdges(phaseIds, blockById, connections, candidateEdges)
  const adjacency = new Map<string, string[]>()
  for (const node of phaseIds) {
    adjacency.set(node, [])
  }
  for (const edge of edges) {
    adjacency.get(edge.from)?.push(edge.to)
  }
  const path = findPath(adjacency, toId, fromId)
  if (path) {
    return `顺序约束不能形成环路：${fromId} → ${path.join(' → ')}`
  }
  return null
}
