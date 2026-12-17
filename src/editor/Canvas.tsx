import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
} from 'react'
import {
  Background,
  BackgroundVariant,
  Controls,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  useConnection,
  useInternalNodes,
  useReactFlow,
  type Connection,
  type Edge,
  type FinalConnectionState,
  type IsValidConnection,
  type OnEdgesChange,
  type OnNodesChange,
} from '@xyflow/react'
import { PROBE_BLOCK_TYPE } from '../blocks/catalog'
import { COMPONENT_TRIGGER_PORT_ID, getDefinitionForBlock } from '../components/definitions'
import { inferConnectionSignalKinds, inferSignalTypes } from '../components/signalTypes'
import { loadLocalComponents } from '../components/library'
import { builtinComponents } from '../components/presets'
import { loadLocalFunctions } from '../functions/library'
import { findBuiltinFunctionModule } from '../functions/builtinModules'
import { loadLocalFunctionModules } from '../functions/moduleLibrary'
import { builtinFunctions } from '../functions/presets'
import { createId } from '../lib/id'
import type { BlockInstance, Connection as ProjectConnection } from '../schema/project'
import { hasTriggerConnection } from '../schema/ports'
import { wouldCreateTriggerCycle } from '../schema/triggerCycles'
import { useEngineStore } from '../store/engineStore'
import { currentGraphOf, useProjectStore } from '../store/projectStore'
import { useThemeStore } from '../store/themeStore'
import { useUiStore } from '../store/uiStore'
import { useTutorialStore } from '../store/tutorialStore'
import { useViewStore } from '../store/viewStore'
import RoutedEdge from './edges/RoutedEdge'
import { buildRoutedEdges, type RoutingNode } from './edges/routing'
import { detectFeedbackEdges, type FeedbackInput } from './feedbackEdges'
import BlockNode, { type BlockFlowNode } from './nodes/BlockNode'
import { usePlacementContext } from './placement'

const nodeTypes = { block: BlockNode }
const edgeTypes = { routed: RoutedEdge, flowDefault: RoutedEdge }

const SCOPE_COLORS = [
  '#e879f9',
  '#c084fc',
  '#f472b6',
  '#a78bfa',
  '#fb923c',
  '#38bdf8',
  '#34d399',
  '#facc15',
]

function hashString(value: string): number {
  let hash = 2166136261
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return hash >>> 0
}

interface ScopeInfo {
  key: string
  color: string
  sourceLabel: string
  nodeIds: Set<string>
  edgeIds: Set<string>
}

interface ScopeAnalysis {
  scopeByNode: Map<string, ScopeInfo>
  scopeByEdge: Map<string, ScopeInfo>
}

/**
 * 按触发作用域（__trigger 门控关系）构建嵌套作用域树：
 * - 同一个触发输出来源（触发源 / 组件或函数的 trigger 输出 / 上游 __done）扇出的
 *   直接下游节点属于同一个作用域；
 * - 作用域成员节点自身的 trigger 输出（__done、dataReady 等）所驱动的下游构成其子作用域；
 * - 悬停某个节点 / 触发连线时高亮“该作用域及其子作用域”，不会把父作用域带上；
 *   无需高亮时也不绘制遮挡性的包围框。
 */
function analyzeTriggerScopes(
  blocks: BlockInstance[],
  connections: ProjectConnection[],
  triggerEdgeIds: ReadonlySet<string>,
): ScopeAnalysis {
  const blockById = new Map(blocks.map((block) => [block.id, block]))

  // 作用域色条颜色沿用触发连通分量（与嵌套拆分前完全一致），
  // 子作用域只改变高亮范围，不改变颜色，避免同一条链出现多种颜色。
  const colorAdjacency = new Map<string, Set<string>>()
  for (const block of blocks) {
    colorAdjacency.set(block.id, new Set())
  }
  for (const connection of connections) {
    if (!triggerEdgeIds.has(connection.id)) {
      continue
    }
    const fromId = connection.from.blockId
    const toId = connection.to.blockId
    if (!blockById.has(fromId) || !blockById.has(toId)) {
      continue
    }
    colorAdjacency.get(fromId)?.add(toId)
    colorAdjacency.get(toId)?.add(fromId)
  }
  const colorKeyByNode = new Map<string, string>()
  const colorVisited = new Set<string>()
  for (const block of blocks) {
    if (colorVisited.has(block.id)) {
      continue
    }
    const stack = [block.id]
    const component: string[] = []
    while (stack.length > 0) {
      const current = stack.pop() as string
      if (colorVisited.has(current)) {
        continue
      }
      colorVisited.add(current)
      component.push(current)
      for (const next of colorAdjacency.get(current) ?? []) {
        if (!colorVisited.has(next)) {
          stack.push(next)
        }
      }
    }
    component.sort()
    const key = component[0] ?? block.id
    for (const id of component) {
      colorKeyByNode.set(id, key)
    }
  }
  interface DirectScope {
    key: string
    sourceBlockId: string
    sourcePort: string
    memberIds: Set<string>
    edgeIds: Set<string>
  }
  const directScopes = new Map<string, DirectScope>()
  const scopeKeyByNode = new Map<string, string>()

  for (const connection of connections) {
    if (connection.to.port !== '__trigger') {
      continue
    }
    const source = blockById.get(connection.from.blockId)
    const target = blockById.get(connection.to.blockId)
    if (!source || !target) {
      continue
    }
    const key = `${source.id}\u0000${connection.from.port}`
    const scope = directScopes.get(key) ?? {
      key,
      sourceBlockId: source.id,
      sourcePort: connection.from.port,
      memberIds: new Set<string>(),
      edgeIds: new Set<string>(),
    }
    scope.memberIds.add(target.id)
    scope.edgeIds.add(connection.id)
    directScopes.set(key, scope)
    scopeKeyByNode.set(target.id, key)
  }

  const children = new Map<string, string[]>()
  const rootSourceScopes = new Map<string, string[]>()
  for (const scope of directScopes.values()) {
    const ownerScopeKey = scopeKeyByNode.get(scope.sourceBlockId)
    if (ownerScopeKey) {
      const list = children.get(ownerScopeKey) ?? []
      list.push(scope.key)
      children.set(ownerScopeKey, list)
    } else {
      const list = rootSourceScopes.get(scope.sourceBlockId) ?? []
      list.push(scope.key)
      rootSourceScopes.set(scope.sourceBlockId, list)
    }
  }

  const expanded = new Map<string, { nodeIds: Set<string>; edgeIds: Set<string> }>()
  const expandScope = (
    key: string,
    visiting: Set<string>,
  ): { nodeIds: Set<string>; edgeIds: Set<string> } => {
    const cached = expanded.get(key)
    if (cached) {
      return cached
    }
    const scope = directScopes.get(key)
    if (!scope || visiting.has(key)) {
      return { nodeIds: new Set(), edgeIds: new Set() }
    }
    visiting.add(key)
    const nodeIds = new Set(scope.memberIds)
    const edgeIds = new Set(scope.edgeIds)
    // 根作用域里的触发源（没有 __trigger）也是作用域的起点，随作用域一起高亮；
    // 被门控的成员节点是父作用域的成员，不会出现在子作用域的高亮集合里。
    if (!scopeKeyByNode.has(scope.sourceBlockId)) {
      nodeIds.add(scope.sourceBlockId)
    }
    for (const childKey of children.get(key) ?? []) {
      const child = expandScope(childKey, visiting)
      for (const id of child.nodeIds) {
        nodeIds.add(id)
      }
      for (const id of child.edgeIds) {
        edgeIds.add(id)
      }
    }
    visiting.delete(key)
    const result = { nodeIds, edgeIds }
    expanded.set(key, result)
    return result
  }

  const sourceLabelOf = (blockId: string): string => blockById.get(blockId)?.name ?? blockId
  const colorOf = (key: string): string =>
    SCOPE_COLORS[hashString(key) % SCOPE_COLORS.length] ?? SCOPE_COLORS[0]
  const colorKeyOf = (blockId: string): string => colorKeyByNode.get(blockId) ?? blockId

  const infoByScopeKey = new Map<string, ScopeInfo>()
  for (const scope of directScopes.values()) {
    const { nodeIds, edgeIds } = expandScope(scope.key, new Set())
    infoByScopeKey.set(scope.key, {
      key: scope.key,
      color: colorOf(colorKeyOf(scope.sourceBlockId)),
      sourceLabel: sourceLabelOf(scope.sourceBlockId),
      nodeIds,
      edgeIds,
    })
  }

  const scopeByNode = new Map<string, ScopeInfo>()
  const scopeByEdge = new Map<string, ScopeInfo>()

  // 被触发节点归属于其 __trigger 来源对应的作用域（父作用域）。
  for (const [nodeId, scopeKey] of scopeKeyByNode) {
    const info = infoByScopeKey.get(scopeKey)
    if (info) {
      scopeByNode.set(nodeId, info)
    }
  }
  // 每条触发门控连线属于它目标所在的作用域（子作用域连线不会带上父作用域）。
  for (const scope of directScopes.values()) {
    const info = infoByScopeKey.get(scope.key)
    if (!info) {
      continue
    }
    for (const edgeId of scope.edgeIds) {
      scopeByEdge.set(edgeId, info)
    }
  }
  // 根作用域中的触发源（触发源元件 / 根作用域组件或函数）本身也可以悬停，
  // 高亮它发出的全部作用域及其子作用域。
  for (const [blockId, scopeKeys] of rootSourceScopes) {
    if (scopeKeyByNode.has(blockId)) {
      continue
    }
    const nodeIds = new Set<string>()
    const edgeIds = new Set<string>()
    for (const key of scopeKeys) {
      const info = infoByScopeKey.get(key)
      if (!info) {
        continue
      }
      for (const id of info.nodeIds) {
        nodeIds.add(id)
      }
      for (const id of info.edgeIds) {
        edgeIds.add(id)
      }
    }
    if (nodeIds.size === 0) {
      continue
    }
    nodeIds.add(blockId)
    const key = `source\u0000${blockId}`
    scopeByNode.set(blockId, {
      key,
      color: colorOf(colorKeyOf(blockId)),
      sourceLabel: sourceLabelOf(blockId),
      nodeIds,
      edgeIds,
    })
  }

  return { scopeByNode, scopeByEdge }
}

function findElementByData(
  root: HTMLElement,
  selectorPrefix: string,
  value: string,
): Element | null {
  const escaped =
    typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
      ? CSS.escape(value)
      : value.replace(/["\\]/g, '\\$&')
  return root.querySelector(`${selectorPrefix}="${escaped}"]`)
}

function buildNodes(
  blocks: BlockInstance[],
  selectedBlockIds: string[],
  connectingSourceId: string | null,
  feedbackInputsByBlock: ReadonlyMap<string, FeedbackInput[]> | undefined,
  frozenBlockIds: ReadonlySet<string>,
  scopeByNode: ReadonlyMap<string, ScopeInfo>,
  triggerConnectedIds: ReadonlySet<string>,
  showTriggerLayer: boolean,
): BlockFlowNode[] {
  const selected = new Set(selectedBlockIds)
  return blocks.map((block) => {
    const scope = showTriggerLayer ? scopeByNode.get(block.id) : undefined
    const showScopeBar = Boolean(scope && triggerConnectedIds.has(block.id))
    return {
      id: block.id,
      type: 'block',
      position: block.position,
      data: {
        blockId: block.id,
        connecting: block.id === connectingSourceId,
        feedbackInputs: feedbackInputsByBlock?.get(block.id),
        frozen: frozenBlockIds.has(block.id),
        scopeColor: showScopeBar ? scope?.color : undefined,
      },
      selected: selected.has(block.id),
    }
  })
}

function buildDefaultEdges(
  connections: ProjectConnection[],
  selectedConnectionId: string | null,
  signalKinds: ReadonlyMap<string, 'number' | 'bool' | 'trigger'> = new Map(),
  feedbackConnectionIds: ReadonlySet<string> = new Set(),
): Edge[] {
  return connections.map((connection) => {
    const signalKind = signalKinds.get(connection.id) ?? 'number'
    const trigger = signalKind === 'trigger'
    const feedback = feedbackConnectionIds.has(connection.id)
    return {
      id: connection.id,
      type: 'flowDefault',
      source: connection.from.blockId,
      sourceHandle: connection.from.port,
      target: connection.to.blockId,
      targetHandle: connection.to.port,
      selected: connection.id === selectedConnectionId,
      className: `flow-edge flow-edge-${signalKind}${feedback ? ' flow-edge-feedback' : ''}`,
      data: {
        flowLayer: trigger ? 'trigger' : 'data',
        signalKind,
        feedback,
        style: 'default',
      },
    }
  })
}

function CanvasInner() {
  const project = useProjectStore((state) => state.project)
  const editStack = useProjectStore((state) => state.editStack)
  const graph = useMemo(() => currentGraphOf(project, editStack), [editStack, project])
  const selectedBlockIds = useProjectStore((state) => state.selectedBlockIds)
  const selectedConnectionId = useProjectStore((state) => state.selectedConnectionId)
  const pendingConnection = useProjectStore((state) => state.pendingConnection)
  const addBlock = useProjectStore((state) => state.addBlock)
  const addComponentInstance = useProjectStore((state) => state.addComponentInstance)
  const addFunctionInstance = useProjectStore((state) => state.addFunctionInstance)
  const addFunctionCallInstance = useProjectStore((state) => state.addFunctionCallInstance)
  const enterComponent = useProjectStore((state) => state.enterComponent)
  const removeBlocks = useProjectStore((state) => state.removeBlocks)
  const updateBlockPosition = useProjectStore((state) => state.updateBlockPosition)
  const addConnection = useProjectStore((state) => state.addConnection)
  const removeConnections = useProjectStore((state) => state.removeConnections)
  const setBlockSelected = useProjectStore((state) => state.setBlockSelected)
  const selectBlocks = useProjectStore((state) => state.selectBlocks)
  const selectConnection = useProjectStore((state) => state.selectConnection)
  const cancelConnection = useProjectStore((state) => state.cancelConnection)
  const beginEdit = useProjectStore((state) => state.beginEdit)
  const endEdit = useProjectStore((state) => state.endEdit)
  const running = useEngineStore((state) => state.status.running)
  const frozenBlocksRaw = useEngineStore((state) => state.status.frozenBlocks)
  const fitViewRequest = useProjectStore((state) => state.fitViewRequest)
  const theme = useThemeStore((state) => state.theme)
  const edgeStyle = useViewStore((state) => state.edgeStyle)
  const showGrid = useViewStore((state) => state.showGrid)
  const snapToGrid = useViewStore((state) => state.snapToGrid)
  const showMiniMap = useViewStore((state) => state.showMiniMap)
  const zoomOnScroll = useViewStore((state) => state.zoomOnScroll)
  const showDataLayer = useViewStore((state) => state.showDataLayer)
  const showBoolLayer = useViewStore((state) => state.showBoolLayer)
  const showTriggerLayer = useViewStore((state) => state.showTriggerLayer)
  const toggleDataLayer = useViewStore((state) => state.toggleDataLayer)
  const toggleBoolLayer = useViewStore((state) => state.toggleBoolLayer)
  const toggleTriggerLayer = useViewStore((state) => state.toggleTriggerLayer)
  const pushNotice = useUiStore((state) => state.pushNotice)
  const openTutorial = useTutorialStore((state) => state.openTutorial)
  const lightTheme = theme === 'light'
  const placementRef = usePlacementContext()
  const containerRef = useRef<HTMLElement | null>(null)
  const lastComponentClick = useRef<{ id: string; time: number } | null>(null)
  const [hoveredScope, setHoveredScope] = useState<{ kind: 'node' | 'edge'; id: string } | null>(
    null,
  )
  const connectionState = useConnection()
  const dragConnectingSourceId = connectionState.inProgress
    ? (connectionState.fromNode?.id ?? null)
    : null
  const connectingSourceId = dragConnectingSourceId ?? pendingConnection?.blockId ?? null

  const { screenToFlowPosition, fitView } = useReactFlow<BlockFlowNode>()

  useLayoutEffect(() => {
    if (!placementRef) {
      return
    }
    placementRef.current = () => {
      const rect = containerRef.current?.getBoundingClientRect()
      if (!rect) {
        return null
      }
      return screenToFlowPosition({
        x: rect.left + rect.width / 2,
        y: rect.top + rect.height / 2,
      })
    }
    return () => {
      if (placementRef.current) {
        placementRef.current = null
      }
    }
  }, [placementRef, screenToFlowPosition])

  useEffect(() => {
    if (fitViewRequest === 0) {
      return
    }
    const timers = [0, 100, 250].map((delay) =>
      window.setTimeout(() => {
        void fitView({ padding: '8%', maxZoom: 1.2 })
      }, delay),
    )
    return () => timers.forEach((timer) => window.clearTimeout(timer))
  }, [fitView, fitViewRequest])

  const feedbackEdgeKinds = useMemo(
    () => detectFeedbackEdges(graph.blocks, graph.connections),
    [graph.blocks, graph.connections],
  )
  const feedbackConnectionIds = useMemo(
    () => new Set(feedbackEdgeKinds.keys()),
    [feedbackEdgeKinds],
  )
  const feedbackInputsByBlock = useMemo(() => {
    const result = new Map<string, FeedbackInput[]>()
    for (const connection of graph.connections) {
      const kind = feedbackEdgeKinds.get(connection.id)
      if (!kind) {
        continue
      }
      const inputs = result.get(connection.to.blockId) ?? []
      inputs.push({ portId: connection.to.port, kind })
      result.set(connection.to.blockId, inputs)
    }
    return result
  }, [feedbackEdgeKinds, graph.connections])

  const frozenBlockIds = useMemo(() => {
    const result = new Set<string>()
    if (editStack.length > 0) {
      return result
    }
    const frozen = frozenBlocksRaw ?? []
    if (frozen.length === 0) {
      return result
    }
    for (const block of graph.blocks) {
      if (frozen.some((id) => id === block.id || id.startsWith(`${block.id}::`))) {
        result.add(block.id)
      }
    }
    return result
  }, [editStack.length, frozenBlocksRaw, graph.blocks])

  const triggerConnectedIds = useMemo(
    () =>
      new Set(
        graph.connections
          .filter((connection) => connection.to.port === COMPONENT_TRIGGER_PORT_ID)
          .map((connection) => connection.to.blockId),
      ),
    [graph.connections],
  )
  const blockDefinitions = useMemo(
    () =>
      new Map(
        graph.blocks.map((block) => [
          block.id,
          getDefinitionForBlock(block, project.components, project.functionModules ?? [], {
            includeDone: triggerConnectedIds.has(block.id),
          }),
        ]),
      ),
    [graph.blocks, project.components, project.functionModules, triggerConnectedIds],
  )
  const declaredInputKinds = useMemo(
    () =>
      graph.component
        ? new Map(graph.component.inputs.map((port) => [port.id, port.kind ?? ('number' as const)]))
        : undefined,
    [graph.component],
  )
  const signalTypes = useMemo(
    () =>
      inferSignalTypes(
        graph.blocks,
        graph.connections,
        project.components,
        declaredInputKinds,
        project.functionModules ?? [],
      ),
    [
      declaredInputKinds,
      graph.blocks,
      graph.connections,
      project.components,
      project.functionModules,
    ],
  )
  const signalKinds = useMemo(() => {
    const result = new Map<string, 'number' | 'bool' | 'trigger'>()
    for (const connection of graph.connections) {
      const sourceType = signalTypes.get(`${connection.from.blockId}:${connection.from.port}`)
      const targetDefinition = blockDefinitions.get(connection.to.blockId)
      const targetPort =
        connection.to.port === COMPONENT_TRIGGER_PORT_ID
          ? { kind: 'trigger' as const }
          : targetDefinition?.inputs.find((port) => port.id === connection.to.port)
      let kind: 'number' | 'bool' | 'trigger' = 'number'
      if (sourceType === 'trigger' || targetPort?.kind === 'trigger') {
        kind = 'trigger'
      } else if (sourceType === 'bool' || targetPort?.kind === 'bool') {
        kind = 'bool'
      }
      result.set(connection.id, kind)
    }
    return result
  }, [blockDefinitions, graph.connections, signalTypes])
  const triggerEdgeIds = useMemo(
    () =>
      new Set(
        [...signalKinds.entries()]
          .filter(([, kind]) => kind === 'trigger')
          .map(([connectionId]) => connectionId),
      ),
    [signalKinds],
  )
  const scopeAnalysis = useMemo(
    () => analyzeTriggerScopes(graph.blocks, graph.connections, triggerEdgeIds),
    [graph.blocks, graph.connections, triggerEdgeIds],
  )
  const hoveredScopeInfo = useMemo(() => {
    if (!hoveredScope || !showTriggerLayer) {
      return null
    }
    if (hoveredScope.kind === 'node') {
      return scopeAnalysis.scopeByNode.get(hoveredScope.id) ?? null
    }
    const scope = scopeAnalysis.scopeByEdge.get(hoveredScope.id)
    if (scope) {
      return scope
    }
    const connection = graph.connections.find((entry) => entry.id === hoveredScope.id)
    return connection ? (scopeAnalysis.scopeByNode.get(connection.from.blockId) ?? null) : null
  }, [graph.connections, hoveredScope, scopeAnalysis, showTriggerLayer])

  const nodes = useMemo(
    () =>
      buildNodes(
        graph.blocks,
        selectedBlockIds,
        connectingSourceId,
        feedbackInputsByBlock,
        frozenBlockIds,
        scopeAnalysis.scopeByNode,
        triggerConnectedIds,
        showTriggerLayer,
      ),
    [
      connectingSourceId,
      feedbackInputsByBlock,
      frozenBlockIds,
      graph.blocks,
      scopeAnalysis,
      selectedBlockIds,
      showTriggerLayer,
      triggerConnectedIds,
    ],
  )
  const nodeIds = useMemo(() => graph.blocks.map((block) => block.id), [graph.blocks])
  const internalNodes = useInternalNodes(nodeIds)
  const nodeLookup = useMemo(
    () => new Map(internalNodes.map((node) => [node.id, node])),
    [internalNodes],
  )
  const visibleConnections = useMemo(
    () =>
      graph.connections.filter((connection) => {
        const kind = signalKinds.get(connection.id) ?? 'number'
        return kind === 'trigger'
          ? showTriggerLayer
          : kind === 'bool'
            ? showBoolLayer
            : showDataLayer
      }),
    [graph.connections, showBoolLayer, showDataLayer, showTriggerLayer, signalKinds],
  )

  const edges = useMemo(() => {
    const built =
      edgeStyle === 'default'
        ? buildDefaultEdges(
            visibleConnections,
            selectedConnectionId,
            signalKinds,
            feedbackConnectionIds,
          )
        : buildRoutedEdges(
            visibleConnections,
            selectedConnectionId,
            nodeLookup as unknown as ReadonlyMap<string, RoutingNode>,
            signalKinds,
            feedbackConnectionIds,
          )
    return built.map((edge) => {
      const signalKind = signalKinds.get(edge.id) ?? 'number'
      const markerEnd =
        signalKind === 'trigger'
          ? 'url(#flow-trigger-arrow)'
          : signalKind === 'bool'
            ? 'url(#flow-bool-arrow)'
            : 'url(#flow-number-arrow)'
      const blocked = frozenBlockIds.has(String(edge.target))
      return {
        ...edge,
        markerEnd,
        className: `${edge.className ?? 'flow-edge'}${blocked ? ' flow-edge-blocked' : ''}`,
        data: {
          ...(typeof edge.data === 'object' && edge.data !== null ? edge.data : {}),
          blocked,
        },
      }
    })
  }, [
    edgeStyle,
    feedbackConnectionIds,
    frozenBlockIds,
    signalKinds,
    visibleConnections,
    nodeLookup,
    selectedConnectionId,
  ])

  // 作用域悬停高亮直接切换 DOM class，不重建 nodes / edges 数组，
  // 避免 React Flow 在悬停时反复同步节点导致光标闪动或卡顿。
  useLayoutEffect(() => {
    const root = containerRef.current
    if (!root) {
      return
    }
    const highlighted = root.querySelectorAll(
      '.flow-node-scope-highlight, .flow-edge-scope-highlight',
    )
    for (const element of highlighted) {
      element.classList.remove('flow-node-scope-highlight', 'flow-edge-scope-highlight')
    }
    if (!showTriggerLayer || !hoveredScopeInfo) {
      return
    }
    for (const id of hoveredScopeInfo.nodeIds) {
      const target = findElementByData(root, '.flow-node[data-block-id', id)
      target?.classList.add('flow-node-scope-highlight')
    }
    for (const id of hoveredScopeInfo.edgeIds) {
      const target = findElementByData(root, '.react-flow__edge[data-id', id)
      target?.classList.add('flow-edge-scope-highlight')
    }
  }, [edges, hoveredScopeInfo, nodes, showTriggerLayer])

  const onNodesChange: OnNodesChange<BlockFlowNode> = useCallback(
    (changeset) => {
      const removed: string[] = []
      for (const change of changeset.toArray()) {
        if (change.type === 'position' && change.position) {
          updateBlockPosition(change.id, change.position)
        } else if (change.type === 'remove') {
          removed.push(change.id)
        } else if (change.type === 'select') {
          setBlockSelected(change.id, change.selected)
        }
      }
      if (removed.length > 0) {
        removeBlocks(removed)
      }
    },
    [removeBlocks, setBlockSelected, updateBlockPosition],
  )

  const onEdgesChange: OnEdgesChange<Edge> = useCallback(
    (changeset) => {
      const removed: string[] = []
      for (const change of changeset.toArray()) {
        if (change.type === 'remove') {
          removed.push(change.id)
        } else if (change.type === 'select') {
          if (change.selected) {
            selectConnection(change.id)
          } else if (useProjectStore.getState().selectedConnectionId === change.id) {
            selectConnection(null)
          }
        }
      }
      if (removed.length > 0) {
        removeConnections(removed)
      }
    },
    [removeConnections, selectConnection],
  )

  const isValidConnection: IsValidConnection = useCallback((connection) => {
    if (
      !connection.source ||
      !connection.target ||
      !connection.sourceHandle ||
      !connection.targetHandle
    ) {
      return false
    }
    const state = useProjectStore.getState()
    const current = currentGraphOf(state.project, state.editStack)
    const source = current.blocks.find((block) => block.id === connection.source)
    const target = current.blocks.find((block) => block.id === connection.target)
    if (!source || !target) {
      return false
    }
    const sourceDefinition = getDefinitionForBlock(
      source,
      state.project.components,
      state.project.functionModules ?? [],
      { includeDone: hasTriggerConnection(source.id, current.connections) },
    )
    const targetDefinition = getDefinitionForBlock(
      target,
      state.project.components,
      state.project.functionModules ?? [],
      { includeDone: hasTriggerConnection(target.id, current.connections) },
    )
    if (!sourceDefinition || !targetDefinition) {
      return false
    }
    const sourcePort = sourceDefinition.outputs.find((port) => port.id === connection.sourceHandle)
    const targetPort = targetDefinition.inputs.find((port) => port.id === connection.targetHandle)
    if (!sourcePort || !targetPort) {
      return false
    }
    const sourceTrigger = sourcePort.kind === 'trigger'
    const targetTrigger = targetPort.kind === 'trigger'
    const targetBool = targetPort.kind === 'bool'
    const acceptsAnySignal = target.type === PROBE_BLOCK_TYPE || target.type === 'scope'
    if (
      !acceptsAnySignal &&
      ((!sourceTrigger && targetTrigger) || (sourceTrigger && !targetTrigger && !targetBool))
    ) {
      return false
    }
    if (
      current.connections.some(
        (edge) => edge.to.blockId === connection.target && edge.to.port === connection.targetHandle,
      )
    ) {
      return false
    }
    const candidateIsTrigger =
      connection.targetHandle === COMPONENT_TRIGGER_PORT_ID ||
      connection.sourceHandle === '__done' ||
      sourceTrigger ||
      targetTrigger
    if (candidateIsTrigger) {
      const kinds = inferConnectionSignalKinds(
        current.blocks,
        current.connections,
        state.project.components,
        undefined,
        state.project.functionModules ?? [],
      )
      const triggerIds = new Set(
        [...kinds.entries()].filter(([, kind]) => kind === 'trigger').map(([id]) => id),
      )
      const candidate: ProjectConnection = {
        id: '__candidate__',
        from: {
          blockId: connection.source,
          port: connection.sourceHandle,
        },
        to: {
          blockId: connection.target,
          port: connection.targetHandle,
        },
      }
      if (
        wouldCreateTriggerCycle(current.blocks, current.connections, triggerIds, candidate, true)
      ) {
        return false
      }
    }
    return true
  }, [])

  const onConnect = useCallback(
    (connection: Connection) => {
      if (!isValidConnection(connection)) {
        return
      }
      addConnection({
        id: createId('c'),
        from: { blockId: connection.source, port: connection.sourceHandle ?? 'y' },
        to: { blockId: connection.target, port: connection.targetHandle ?? 'u' },
      })
    },
    [addConnection, isValidConnection],
  )

  const connectToNode = useCallback(
    (sourceBlockId: string, sourcePort: string, targetId: string): boolean => {
      if (useEngineStore.getState().status.running) {
        return false
      }
      const state = useProjectStore.getState()
      const current = currentGraphOf(state.project, state.editStack)
      const source = current.blocks.find((block) => block.id === sourceBlockId)
      const target = current.blocks.find((block) => block.id === targetId)
      if (!source || !target || source.id === target.id) {
        return false
      }
      const sourceDefinition = getDefinitionForBlock(
        source,
        state.project.components,
        state.project.functionModules ?? [],
        { includeDone: hasTriggerConnection(source.id, current.connections) },
      )
      const targetDefinition = getDefinitionForBlock(
        target,
        state.project.components,
        state.project.functionModules ?? [],
        { includeDone: hasTriggerConnection(target.id, current.connections) },
      )
      if (!sourceDefinition || !targetDefinition) {
        return false
      }
      const sourcePortDef = sourceDefinition.outputs.find((port) => port.id === sourcePort)
      if (!sourcePortDef) {
        return false
      }
      const sourceTrigger = sourcePortDef.kind === 'trigger'

      const usedPorts = new Set(
        current.connections
          .filter((connection) => connection.to.blockId === target.id)
          .map((connection) => connection.to.port),
      )
      const acceptsAnySignal = target.type === PROBE_BLOCK_TYPE || target.type === 'scope'
      const freeInput = acceptsAnySignal
        ? targetDefinition.inputs.find((port) => !usedPorts.has(port.id))
        : sourceTrigger
          ? (targetDefinition.inputs.find(
              (port) => !usedPorts.has(port.id) && port.kind === 'trigger',
            ) ??
            targetDefinition.inputs.find((port) => !usedPorts.has(port.id) && port.kind === 'bool'))
          : targetDefinition.inputs.find(
              (port) => !usedPorts.has(port.id) && port.kind !== 'trigger',
            )
      if (!freeInput) {
        if (acceptsAnySignal) {
          pushNotice(`「${target.name}」没有空闲的输入端口`, 'warning')
        } else if (sourceTrigger) {
          pushNotice(`「${target.name}」没有空闲的触发输入端口`, 'warning')
        } else {
          pushNotice(`「${target.name}」没有空闲的数据输入端口`, 'warning')
        }
        return false
      }

      const candidate: Connection = {
        source: source.id,
        target: target.id,
        sourceHandle: sourcePort,
        targetHandle: freeInput.id,
      }
      if (!isValidConnection(candidate)) {
        return false
      }
      addConnection({
        id: createId('c'),
        from: { blockId: source.id, port: sourcePort },
        to: { blockId: target.id, port: freeInput.id },
      })
      return true
    },
    [addConnection, isValidConnection, pushNotice],
  )

  const handleConnectEnd = useCallback(
    (event: MouseEvent | TouchEvent, state: FinalConnectionState) => {
      if (!state.fromNode || state.toHandle) {
        return
      }
      const sourcePort = state.fromHandle?.id
      if (!sourcePort) {
        return
      }

      // 拖到节点主体时 React Flow 的 toNode 可能为空，用指针位置兜底识别目标
      let targetId = state.toNode?.id ?? null
      if (!targetId) {
        const touch = 'changedTouches' in event ? event.changedTouches[0] : undefined
        const clientX = 'clientX' in event ? event.clientX : touch?.clientX
        const clientY = 'clientY' in event ? event.clientY : touch?.clientY
        if (clientX !== undefined && clientY !== undefined) {
          const element = document
            .elementFromPoint(clientX, clientY)
            ?.closest<HTMLElement>('[data-block-id]')
          targetId = element?.dataset.blockId ?? null
        }
      }

      if (targetId) {
        connectToNode(state.fromNode.id, sourcePort, targetId)
      }
    },
    [connectToNode],
  )

  const onDrop = useCallback(
    (event: DragEvent<HTMLDivElement>) => {
      event.preventDefault()
      if (running) {
        return
      }
      const position = screenToFlowPosition({ x: event.clientX, y: event.clientY })
      const type = event.dataTransfer.getData('application/x-sim-block')
      if (type) {
        addBlock(type, position)
        return
      }
      const componentId = event.dataTransfer.getData('application/x-sim-component')
      if (componentId) {
        const state = useProjectStore.getState()
        const component =
          state.project.components.find((entry) => entry.id === componentId) ??
          builtinComponents.find((entry) => entry.id === componentId) ??
          loadLocalComponents().find((entry) => entry.id === componentId)
        if (component) {
          addComponentInstance(component.id, position, component)
        }
        return
      }
      const functionCallData = event.dataTransfer.getData('application/x-sim-function-call')
      if (functionCallData) {
        try {
          const parsed = JSON.parse(functionCallData) as { moduleId?: string; method?: string }
          const state = useProjectStore.getState()
          const module =
            (parsed.moduleId
              ? state.project.functionModules?.find((entry) => entry.id === parsed.moduleId)
              : undefined) ??
            (parsed.moduleId ? findBuiltinFunctionModule(parsed.moduleId) : undefined) ??
            (parsed.moduleId
              ? loadLocalFunctionModules().find((entry) => entry.id === parsed.moduleId)
              : undefined)
          if (module && parsed.method) {
            addFunctionCallInstance(module, parsed.method, position)
          } else {
            pushNotice('找不到这个函数对象或方法，请先重新导入函数库', 'warning')
          }
        } catch {
          pushNotice('函数库拖拽数据无效', 'warning')
        }
        return
      }
      const functionId = event.dataTransfer.getData('application/x-sim-function')
      if (!functionId) {
        return
      }
      const definition =
        builtinFunctions.find((entry) => entry.id === functionId) ??
        loadLocalFunctions().find((entry) => entry.id === functionId)
      if (definition) {
        addFunctionInstance(definition.id, position, definition)
      } else {
        pushNotice('找不到这个函数定义，请先重新导入函数库', 'warning')
      }
    },
    [
      addBlock,
      addComponentInstance,
      addFunctionInstance,
      addFunctionCallInstance,
      pushNotice,
      running,
      screenToFlowPosition,
    ],
  )

  const onDragOver = useCallback((event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    event.dataTransfer.dropEffect = 'move'
  }, [])

  return (
    <section
      className={`canvas${showDataLayer ? '' : ' canvas-hide-data-layer'}${
        showBoolLayer ? '' : ' canvas-hide-bool-layer'
      }${showTriggerLayer ? '' : ' canvas-hide-trigger-layer'}${
        showTriggerLayer && !showDataLayer && !showBoolLayer ? ' canvas-trigger-only' : ''
      }`}
      aria-label="画布"
      ref={containerRef}
    >
      <svg className="flow-marker-defs" aria-hidden="true">
        <defs>
          <marker
            id="flow-trigger-arrow"
            viewBox="0 0 10 10"
            refX="8"
            refY="5"
            markerWidth="6"
            markerHeight="6"
            orient="auto-start-reverse"
          >
            <path d="M9 5 L2 1 L0 5 L2 9 Z" fill="#e879f9" />
          </marker>
          <marker
            id="flow-bool-arrow"
            viewBox="0 0 10 10"
            refX="8"
            refY="5"
            markerWidth="6"
            markerHeight="6"
            orient="auto-start-reverse"
          >
            <path d="M9 5 L2 1 L0 5 L2 9 Z" fill="#9bd49d" />
          </marker>
          <marker
            id="flow-number-arrow"
            viewBox="0 0 10 10"
            refX="8"
            refY="5"
            markerWidth="6"
            markerHeight="6"
            orient="auto-start-reverse"
          >
            <path d="M9 5 L2 1 L0 5 L2 9 Z" fill="var(--signal-number, #ffffff)" />
          </marker>
        </defs>
      </svg>
      <ReactFlow<BlockFlowNode, Edge>
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={onConnect}
        onConnectEnd={handleConnectEnd}
        onEdgeClick={(_event, edge) => selectConnection(edge.id)}
        onNodeMouseEnter={(_event, node) => {
          if (showTriggerLayer && scopeAnalysis.scopeByNode.has(node.id)) {
            setHoveredScope({ kind: 'node', id: node.id })
          }
        }}
        onNodeMouseLeave={(_event, node) => {
          setHoveredScope((current) =>
            current?.kind === 'node' && current.id === node.id ? null : current,
          )
        }}
        onEdgeMouseEnter={(_event, edge) => {
          if (showTriggerLayer && scopeAnalysis.scopeByEdge.has(edge.id)) {
            setHoveredScope({ kind: 'edge', id: edge.id })
          }
        }}
        onEdgeMouseLeave={(_event, edge) => {
          setHoveredScope((current) =>
            current?.kind === 'edge' && current.id === edge.id ? null : current,
          )
        }}
        onNodeClick={(event, node) => {
          if (pendingConnection) {
            if (pendingConnection.blockId === node.id) {
              cancelConnection()
              return
            }
            connectToNode(pendingConnection.blockId, pendingConnection.port, node.id)
            cancelConnection()
            return
          }
          if ((event.target as HTMLElement).closest('.react-flow__handle')) {
            return
          }
          const state = useProjectStore.getState()
          const current = currentGraphOf(state.project, state.editStack)
          const clicked = current.blocks.find((block) => block.id === node.id)
          if (clicked?.type !== 'component') {
            lastComponentClick.current = null
            return
          }
          const now = Date.now()
          const previous = lastComponentClick.current
          if (previous && previous.id === node.id && now - previous.time < 400) {
            lastComponentClick.current = null
            const componentId =
              typeof clicked.params.componentId === 'string' ? clicked.params.componentId : ''
            if (componentId) {
              enterComponent(componentId)
            }
          } else {
            lastComponentClick.current = { id: node.id, time: now }
          }
        }}
        onPaneClick={() => {
          lastComponentClick.current = null
          cancelConnection()
          selectBlocks([])
          selectConnection(null)
        }}
        connectOnClick={false}
        onNodeDragStart={beginEdit}
        onNodeDragStop={endEdit}
        onDrop={onDrop}
        onDragOver={onDragOver}
        isValidConnection={isValidConnection}
        multiSelectionKeyCode={['Meta', 'Control', 'Shift']}
        minZoom={0.2}
        maxZoom={2}
        snapToGrid={snapToGrid}
        snapGrid={[16, 16]}
        zoomOnScroll={zoomOnScroll}
        deleteKeyCode={null}
        nodesDraggable={!running}
        nodesConnectable={!running}
        edgesReconnectable={!running}
        proOptions={{ hideAttribution: false }}
      >
        {showGrid && (
          <Background
            variant={BackgroundVariant.Dots}
            gap={22}
            size={1.4}
            color={lightTheme ? '#a9bbd1' : '#3f516b'}
          />
        )}
        <Controls position="bottom-right" showInteractive={false} />
        {graph.blocks.length > 0 && showMiniMap && (
          <MiniMap
            position="top-right"
            pannable
            zoomable
            bgColor={lightTheme ? '#f8fafc' : '#0f141b'}
            nodeColor={lightTheme ? '#c7d2de' : '#2a3342'}
            maskColor={lightTheme ? 'rgba(31, 120, 209, 0.1)' : 'rgba(0, 0, 0, 0.55)'}
            maskStrokeColor={lightTheme ? '#1f78d1' : '#4ea8ff'}
            maskStrokeWidth={1.5}
            className="canvas-minimap"
          />
        )}
      </ReactFlow>

      {graph.blocks.length === 0 && (
        <div className="canvas-empty">
          <div className="canvas-empty-graphic" aria-hidden="true">
            <span className="node-node" />
            <span className="node-link" />
            <span className="node-node" />
          </div>
          <h2>空白画布</h2>
          <p>从左侧元件库拖入元件并连线，或单击元件快速添加</p>
          <span className="badge">
            数据 / bool 线：无环同 tick 传播，反馈回边延迟一拍 · 触发线不允许回边
          </span>
          <div className="canvas-empty-actions">
            <button
              className="btn btn-small btn-primary"
              type="button"
              onPointerDown={(event) => event.stopPropagation()}
              onClick={(event) => {
                event.stopPropagation()
                openTutorial()
              }}
            >
              新手教程
            </button>
          </div>
        </div>
      )}

      <div className="canvas-statusbar">
        <div className="flow-layer-controls" role="group" aria-label="流图层">
          <button
            type="button"
            className={`flow-layer-btn${showDataLayer ? ' is-on' : ''}`}
            aria-pressed={showDataLayer}
            title="数据流层（数值数据流）：显示/隐藏数值数据连线与端口；上游数值更新沿数据边触发下游重算。数据线与 bool 线允许反馈环，回边自动延迟一拍"
            onClick={toggleDataLayer}
          >
            <span className="flow-layer-swatch flow-layer-swatch-data" aria-hidden="true" />
            数据流层
          </button>
          <button
            type="button"
            className={`flow-layer-btn${showBoolLayer ? ' is-on' : ''}`}
            aria-pressed={showBoolLayer}
            title="bool 流层（布尔信号）：显示/隐藏布尔连线与端口；表示逻辑 0 / 1 的比较与逻辑运算。与数据线一样支持反馈回边（延迟一拍）"
            onClick={toggleBoolLayer}
          >
            <span className="flow-layer-swatch flow-layer-swatch-bool" aria-hidden="true" />
            bool层
          </button>
          <button
            type="button"
            className={`flow-layer-btn${showTriggerLayer ? ' is-on' : ''}`}
            aria-pressed={showTriggerLayer}
            title="触发流层（执行触发作用域）：显示/隐藏触发连线与端口；触发有效时执行，无效时冻结；每个触发输入只允许一个来源，触发线不允许回边成环"
            onClick={toggleTriggerLayer}
          >
            <span className="flow-layer-swatch flow-layer-swatch-trigger" aria-hidden="true" />
            触发流层
          </button>
        </div>
        <span>
          {pendingConnection
            ? '已选择起点：点击目标节点完成连线（Esc 取消）'
            : selectedConnectionId
              ? '连线已选中 · Delete 删除'
              : '拖动端口或点击端口连线'}
        </span>
        <span>
          元件 {graph.blocks.length} · 连线 {graph.connections.length}
        </span>
      </div>
    </section>
  )
}

export default function Canvas() {
  return (
    <ReactFlowProvider>
      <CanvasInner />
    </ReactFlowProvider>
  )
}
