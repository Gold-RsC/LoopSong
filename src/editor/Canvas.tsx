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
import { PROBE_BLOCK_TYPE, type BlockDefinition } from '../blocks/catalog'
import { COMPONENT_TRIGGER_PORT_ID, getDefinitionForBlock } from '../components/definitions'
import {
  inferConnectionSignalKinds,
  inferSignalTypes,
  type SignalType,
} from '../components/signalTypes'
import { loadLocalComponents } from '../components/library'
import { builtinComponents } from '../components/presets'
import { loadLocalFunctions } from '../functions/library'
import { findBuiltinFunctionModule } from '../functions/builtinModules'
import { FUNCTION_CALL_BLOCK_TYPE, resolveFunctionCall } from '../functions/functionCall'
import { isBuiltinFunctionModuleId, loadLocalFunctionModules } from '../functions/moduleLibrary'
import { builtinFunctions } from '../functions/presets'
import { clearDebugEngine, debugStepEngine } from '../engine/client'
import { createId } from '../lib/id'
import {
  isFlatModeEnabled,
  type BlockInstance,
  type Connection as ProjectConnection,
  type FunctionModuleDefinition,
} from '../schema/project'
import { hasTriggerConnection } from '../schema/ports'
import {
  checkOrderEdgeCandidate,
  ORDER_EDGE_UI_PREFIX,
  ORDER_SOURCE_HANDLE,
  ORDER_TARGET_HANDLE,
} from '../schema/orderPolicy'
import { wouldCreateTriggerCycle } from '../schema/triggerCycles'
import { useEngineStore } from '../store/engineStore'
import { resolveFrozenBlockIds } from '../lib/frozenBlocks'
import type { RecentProjectSummary } from '../store/fileStorage'
import { currentGraphOf, useProjectStore } from '../store/projectStore'
import { useThemeStore } from '../store/themeStore'
import { useUiStore } from '../store/uiStore'
import { useTutorialStore } from '../store/tutorialStore'
import { useViewStore } from '../store/viewStore'
import OrderEdge from './edges/OrderEdge'
import RoutedEdge from './edges/RoutedEdge'
import { buildRoutedEdges, type RoutingNode } from './edges/routing'
import { detectFeedbackEdges, type FeedbackEdgeKind, type FeedbackInput } from './feedbackEdges'
import BlockNode, { type BlockFlowNode } from './nodes/BlockNode'
import FunctionModuleDialog from './FunctionModuleDialog'
import { saveFunctionModuleEdits } from './functionModuleEditing'
import {
  buildFlatEmbedding,
  makeScopedId,
  resolveScopedBlock,
  type FlatEmbedding,
  type FlatEmbeddedNode,
} from './scopedGraph'
import { usePlacementContext } from './placement'

const nodeTypes = { block: BlockNode }
const edgeTypes = { routed: RoutedEdge, flowDefault: RoutedEdge, order: OrderEdge }

function formatDebugValue(value: number): string {
  if (!Number.isFinite(value)) {
    return '—'
  }
  if (value === 0) {
    return '0'
  }
  const magnitude = Math.abs(value)
  if (magnitude >= 10000 || magnitude < 0.001) {
    return value.toExponential(2)
  }
  return String(Number(value.toPrecision(4)))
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
  /** 作用域链条的入口节点（直接由根作用域触发源 / 根级 trigger 输出触发）。 */
  scopeStartNodeIds: Set<string>
}

/**
 * 按触发作用域（__trigger 门控关系）划分作用域：
 * - 真正的触发来源（触发源元件的 trig 输出、组件 / 函数的 trigger 返回值输出）开启一个作用域；
 * - 节点的 `__done` 只是把同一个触发继续传递给下游（同一作用域），不算新的触发源；
 * - 作用域内的成员节点通过 `__done` 串起来的整条链 / 扇出都属于同一个作用域；
 * - 被作用域内节点的新 trigger 输出触发时，开启一个独立子作用域（悬停子作用域不会带上父作用域）；
 * - 触发源本身不算作用域成员，不参与高亮；也不绘制遮挡性的包围框。
 */
function analyzeTriggerScopes(
  blocks: BlockInstance[],
  connections: ProjectConnection[],
): ScopeAnalysis {
  const blockById = new Map(blocks.map((block) => [block.id, block]))

  const gateEdges = connections.filter((connection) => {
    if (connection.to.port !== '__trigger') {
      return false
    }
    return blockById.has(connection.from.blockId) && blockById.has(connection.to.blockId)
  })
  const incomingGateByTarget = new Map<string, ProjectConnection>()
  for (const edge of gateEdges) {
    incomingGateByTarget.set(edge.to.blockId, edge)
  }

  const scopeKeyOfSource = (blockId: string, port: string): string => `${blockId}\u0000${port}`
  const rootSourceBlockByScope = new Map<string, string>()
  const scopeStartNodeIds = new Set<string>()
  for (const edge of gateEdges) {
    if (edge.from.port === '__done') {
      continue
    }
    const key = scopeKeyOfSource(edge.from.blockId, edge.from.port)
    rootSourceBlockByScope.set(key, edge.from.blockId)
    // 直接由真正触发源触发的成员是作用域入口，只有它们保留左侧色条。
    scopeStartNodeIds.add(edge.to.blockId)
  }

  const scopeKeyMemo = new Map<string, string | null>()
  const resolving = new Set<string>()
  const resolveScopeKey = (nodeId: string): string | null => {
    if (scopeKeyMemo.has(nodeId)) {
      return scopeKeyMemo.get(nodeId) ?? null
    }
    if (resolving.has(nodeId)) {
      return null
    }
    const incoming = incomingGateByTarget.get(nodeId)
    if (!incoming) {
      scopeKeyMemo.set(nodeId, null)
      return null
    }
    resolving.add(nodeId)
    let key: string | null
    if (incoming.from.port === '__done') {
      // __done 只负责把同一个触发继续传下去，下游仍属于上游所在的作用域。
      key = resolveScopeKey(incoming.from.blockId)
    } else {
      key = scopeKeyOfSource(incoming.from.blockId, incoming.from.port)
    }
    resolving.delete(nodeId)
    scopeKeyMemo.set(nodeId, key)
    return key
  }

  const scopeNodeIds = new Map<string, Set<string>>()
  const scopeEdgeIds = new Map<string, Set<string>>()
  const scopeKeyByNode = new Map<string, string>()
  for (const edge of gateEdges) {
    const targetId = edge.to.blockId
    const key = resolveScopeKey(targetId)
    if (!key) {
      continue
    }
    scopeKeyByNode.set(targetId, key)
    const nodes = scopeNodeIds.get(key) ?? new Set<string>()
    nodes.add(targetId)
    scopeNodeIds.set(key, nodes)
    const edges = scopeEdgeIds.get(key) ?? new Set<string>()
    edges.add(edge.id)
    scopeEdgeIds.set(key, edges)
  }

  const sourceLabelOf = (blockId: string): string => blockById.get(blockId)?.name ?? blockId

  const scopeByNode = new Map<string, ScopeInfo>()
  const scopeByEdge = new Map<string, ScopeInfo>()
  const infoByScopeKey = new Map<string, ScopeInfo>()
  for (const [key, nodeIds] of scopeNodeIds) {
    const rootSourceBlock = rootSourceBlockByScope.get(key)
    const firstNode = [...nodeIds][0] ?? rootSourceBlock ?? key
    const info: ScopeInfo = {
      key,
      color: '#e879f9',
      sourceLabel: sourceLabelOf(rootSourceBlock ?? firstNode),
      nodeIds,
      edgeIds: scopeEdgeIds.get(key) ?? new Set<string>(),
    }
    infoByScopeKey.set(key, info)
  }
  for (const [nodeId, key] of scopeKeyByNode) {
    const info = infoByScopeKey.get(key)
    if (info) {
      scopeByNode.set(nodeId, info)
    }
  }
  for (const edge of gateEdges) {
    const targetKey = scopeKeyByNode.get(edge.to.blockId)
    const info = targetKey ? infoByScopeKey.get(targetKey) : undefined
    if (info) {
      scopeByEdge.set(edge.id, info)
    }
  }

  return { scopeByNode, scopeByEdge, scopeStartNodeIds }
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

interface ScopeMeta {
  definitions: Map<string, BlockDefinition | undefined>
  triggerConnectedIds: Set<string>
  signalTypes: Map<string, SignalType>
  signalKinds: Map<string, SignalType>
  feedbackKinds: Map<string, FeedbackEdgeKind>
}

interface EmbeddedNodeContext {
  embedding: FlatEmbedding
  selectedBlockIds: string[]
  connectingSourceId: string | null
  feedbackInputsByBlock: ReadonlyMap<string, FeedbackInput[]>
  frozenRootIds: ReadonlySet<string>
  frozenRuntimeSet: ReadonlySet<string>
  frozenRuntimeList: readonly string[]
  insideComponentEditor: boolean
  scopeByNode: ReadonlyMap<string, ScopeInfo>
  rootTriggerConnectedIds: ReadonlySet<string>
  scopeStartNodeIds: ReadonlySet<string>
  showTriggerLayer: boolean
  showOrderLayer: boolean
}

function isEmbeddedNodeFrozen(node: FlatEmbeddedNode, context: EmbeddedNodeContext): boolean {
  if (node.scopePrefix === '') {
    return context.frozenRootIds.has(node.id)
  }
  if (context.insideComponentEditor) {
    return context.frozenRuntimeList.some(
      (runtimeId) => runtimeId === node.id || runtimeId.endsWith(`::${node.id}`),
    )
  }
  return context.frozenRuntimeSet.has(node.id)
}

function buildEmbeddedNodes(context: EmbeddedNodeContext): BlockFlowNode[] {
  const {
    embedding,
    selectedBlockIds,
    connectingSourceId,
    feedbackInputsByBlock,
    scopeByNode,
    rootTriggerConnectedIds,
    scopeStartNodeIds,
    showTriggerLayer,
    showOrderLayer,
  } = context
  const selected = new Set(selectedBlockIds)
  return embedding.nodes.map((node) => {
    const isRoot = node.scopePrefix === ''
    const scope = isRoot && showTriggerLayer ? scopeByNode.get(node.id) : undefined
    const showScopeBar = Boolean(
      scope && isRoot && rootTriggerConnectedIds.has(node.id) && scopeStartNodeIds.has(node.id),
    )
    const position = isRoot ? node.block.position : (node.framePosition ?? node.block.position)
    const flatStyle = node.flatLayout
      ? { width: node.flatLayout.width, height: node.flatLayout.height }
      : undefined
    return {
      id: node.id,
      type: 'block',
      position,
      ...(node.parentId ? { parentId: node.parentId } : {}),
      ...(flatStyle ? { className: 'flow-node-flat-node', style: flatStyle } : {}),
      data: {
        blockId: node.id,
        connecting: node.id === connectingSourceId,
        feedbackInputs: feedbackInputsByBlock.get(node.id),
        frozen: isEmbeddedNodeFrozen(node, context),
        scopeColor: showScopeBar ? scope?.color : undefined,
        showOrderLayer,
        ...(!isRoot && node.dragOffset && node.dragMin
          ? {
              drag: {
                offsetX: node.dragOffset.x,
                offsetY: node.dragOffset.y,
                minX: node.dragMin.x,
                minY: node.dragMin.y,
              },
            }
          : {}),
      },
      selected: selected.has(node.id),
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

export interface CanvasEmptyActions {
  onOpenProject: () => void
  onOpenExamples: () => void
  recent: RecentProjectSummary[]
  onOpenRecent: (id: string) => void
}

function CanvasInner({ emptyActions }: { emptyActions?: CanvasEmptyActions }) {
  const project = useProjectStore((state) => state.project)
  const editStack = useProjectStore((state) => state.editStack)
  const graph = useMemo(() => currentGraphOf(project, editStack), [editStack, project])
  const selectedBlockIds = useProjectStore((state) => state.selectedBlockIds)
  const selectedConnectionId = useProjectStore((state) => state.selectedConnectionId)
  const selectedOrderEdgeId = useProjectStore((state) => state.selectedOrderEdgeId)
  const pendingConnection = useProjectStore((state) => state.pendingConnection)
  const addBlock = useProjectStore((state) => state.addBlock)
  const addComponentInstance = useProjectStore((state) => state.addComponentInstance)
  const addFunctionInstance = useProjectStore((state) => state.addFunctionInstance)
  const addFunctionCallInstance = useProjectStore((state) => state.addFunctionCallInstance)
  const enterComponent = useProjectStore((state) => state.enterComponent)
  const removeBlocks = useProjectStore((state) => state.removeBlocks)
  const updateBlockPosition = useProjectStore((state) => state.updateBlockPosition)
  const addConnection = useProjectStore((state) => state.addConnection)
  const addOrderEdge = useProjectStore((state) => state.addOrderEdge)
  const removeConnections = useProjectStore((state) => state.removeConnections)
  const removeOrderEdges = useProjectStore((state) => state.removeOrderEdges)
  const selectOrderEdge = useProjectStore((state) => state.selectOrderEdge)
  const setBlockSelected = useProjectStore((state) => state.setBlockSelected)
  const selectBlocks = useProjectStore((state) => state.selectBlocks)
  const selectConnection = useProjectStore((state) => state.selectConnection)
  const cancelConnection = useProjectStore((state) => state.cancelConnection)
  const beginEdit = useProjectStore((state) => state.beginEdit)
  const endEdit = useProjectStore((state) => state.endEdit)
  const running = useEngineStore((state) => state.status.running)
  const debugStep = useEngineStore((state) => state.status.debugStep)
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
  const showOrderLayer = useViewStore((state) => state.showOrderLayer)
  const toggleDataLayer = useViewStore((state) => state.toggleDataLayer)
  const toggleBoolLayer = useViewStore((state) => state.toggleBoolLayer)
  const toggleTriggerLayer = useViewStore((state) => state.toggleTriggerLayer)
  const toggleOrderLayer = useViewStore((state) => state.toggleOrderLayer)
  const pushNotice = useUiStore((state) => state.pushNotice)
  const openTutorial = useTutorialStore((state) => state.openTutorial)
  const lightTheme = theme === 'light'
  const placementRef = usePlacementContext()
  const containerRef = useRef<HTMLElement | null>(null)
  const lastNodeClick = useRef<{ id: string; time: number } | null>(null)
  const [functionEditorModule, setFunctionEditorModule] =
    useState<FunctionModuleDefinition | null>(null)
  const [hoveredScope, setHoveredScope] = useState<{ kind: 'node' | 'edge'; id: string } | null>(
    null,
  )
  const connectionState = useConnection()
  const dragConnectingSourceId = connectionState.inProgress
    ? (connectionState.fromNode?.id ?? null)
    : null
  const connectingSourceId = dragConnectingSourceId ?? pendingConnection?.blockId ?? null
  const debugBlockSegments = debugStep ? debugStep.blockId.split('::') : []
  const debugTopBlockId = debugStep
    ? editStack.length > 0
      ? (debugBlockSegments[debugBlockSegments.length - 1] ?? null)
      : (debugBlockSegments[0] ?? null)
    : null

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

  const flatMode = isFlatModeEnabled(project)
  const embedding = useMemo(
    () =>
      buildFlatEmbedding({
        flatMode,
        components: project.components,
        functionModules: project.functionModules ?? [],
        rootGraph: {
          blocks: graph.blocks,
          connections: graph.connections,
          orderEdges: graph.orderEdges ?? [],
          component: graph.component,
        },
      }),
    [
      flatMode,
      graph.blocks,
      graph.component,
      graph.connections,
      graph.orderEdges,
      project.components,
      project.functionModules,
    ],
  )

  const scopeMetaByPrefix = useMemo(() => {
    const result = new Map<string, ScopeMeta>()
    for (const scope of embedding.scopes) {
      const definitions = new Map<string, BlockDefinition | undefined>()
      for (const block of scope.graph.blocks) {
        definitions.set(
          block.id,
          getDefinitionForBlock(block, project.components, project.functionModules ?? [], {
            includeDone: scope.triggerConnectedIds.has(block.id),
          }),
        )
      }
      const declaredKinds = scope.graph.component
        ? new Map(
            scope.graph.component.inputs.map((port) => [port.id, port.kind ?? ('number' as const)]),
          )
        : undefined
      const signalTypes = inferSignalTypes(
        scope.graph.blocks,
        scope.graph.connections,
        project.components,
        declaredKinds,
        project.functionModules ?? [],
      )
      const signalKinds = new Map<string, SignalType>()
      for (const connection of scope.graph.connections) {
        const sourceType = signalTypes.get(`${connection.from.blockId}:${connection.from.port}`)
        const targetDefinition = definitions.get(connection.to.blockId)
        const targetPort =
          connection.to.port === COMPONENT_TRIGGER_PORT_ID
            ? { kind: 'trigger' as const }
            : targetDefinition?.inputs.find((port) => port.id === connection.to.port)
        let kind: SignalType = 'number'
        if (sourceType === 'trigger' || targetPort?.kind === 'trigger') {
          kind = 'trigger'
        } else if (sourceType === 'bool' || targetPort?.kind === 'bool') {
          kind = 'bool'
        }
        signalKinds.set(connection.id, kind)
      }
      const feedbackKinds = detectFeedbackEdges(scope.graph.blocks, scope.graph.connections)
      result.set(scope.scopePrefix, {
        definitions,
        triggerConnectedIds: scope.triggerConnectedIds,
        signalTypes,
        signalKinds,
        feedbackKinds,
      })
    }
    return result
  }, [embedding, project.components, project.functionModules])

  const rootTriggerConnectedIds = useMemo(
    () => scopeMetaByPrefix.get('')?.triggerConnectedIds ?? new Set<string>(),
    [scopeMetaByPrefix],
  )

  const feedbackInputsByBlock = useMemo(() => {
    const result = new Map<string, FeedbackInput[]>()
    for (const scope of embedding.scopes) {
      const meta = scopeMetaByPrefix.get(scope.scopePrefix)
      if (!meta) {
        continue
      }
      for (const connection of scope.graph.connections) {
        const kind = meta.feedbackKinds.get(connection.id)
        if (!kind) {
          continue
        }
        const targetId = makeScopedId(scope.scopePrefix, connection.to.blockId)
        const inputs = result.get(targetId) ?? []
        inputs.push({ portId: connection.to.port, kind })
        result.set(targetId, inputs)
      }
    }
    return result
  }, [embedding.scopes, scopeMetaByPrefix])

  const scopedSignalKinds = useMemo(() => {
    const result = new Map<string, SignalType>()
    for (const scope of embedding.scopes) {
      const meta = scopeMetaByPrefix.get(scope.scopePrefix)
      if (!meta) {
        continue
      }
      for (const connection of scope.graph.connections) {
        result.set(
          makeScopedId(scope.scopePrefix, connection.id),
          meta.signalKinds.get(connection.id) ?? 'number',
        )
      }
    }
    return result
  }, [embedding.scopes, scopeMetaByPrefix])

  const scopedFeedbackConnectionIds = useMemo(() => {
    const result = new Set<string>()
    for (const scope of embedding.scopes) {
      const meta = scopeMetaByPrefix.get(scope.scopePrefix)
      if (!meta) {
        continue
      }
      for (const connectionId of meta.feedbackKinds.keys()) {
        result.add(makeScopedId(scope.scopePrefix, connectionId))
      }
    }
    return result
  }, [embedding.scopes, scopeMetaByPrefix])

  const frozenRuntimeSet = useMemo(() => new Set(frozenBlocksRaw ?? []), [frozenBlocksRaw])
  const frozenBlockIds = useMemo(
    () =>
      resolveFrozenBlockIds(
        graph.blocks.map((block) => block.id),
        frozenBlocksRaw,
        editStack.length > 0,
      ),
    [editStack.length, frozenBlocksRaw, graph.blocks],
  )
  const frozenEdgeTargetIds = useMemo(() => {
    const result = new Set(frozenBlockIds)
    for (const node of embedding.nodes) {
      if (node.scopePrefix === '') {
        continue
      }
      const frozen =
        editStack.length > 0
          ? (frozenBlocksRaw ?? []).some(
              (runtimeId) => runtimeId === node.id || runtimeId.endsWith(`::${node.id}`),
            )
          : frozenRuntimeSet.has(node.id)
      if (frozen) {
        result.add(node.id)
      }
    }
    return result
  }, [editStack.length, embedding.nodes, frozenBlockIds, frozenBlocksRaw, frozenRuntimeSet])

  const scopeAnalysis = useMemo(
    () => analyzeTriggerScopes(graph.blocks, graph.connections),
    [graph.blocks, graph.connections],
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
      buildEmbeddedNodes({
        embedding,
        selectedBlockIds,
        connectingSourceId,
        feedbackInputsByBlock,
        frozenRootIds: frozenBlockIds,
        frozenRuntimeSet,
        frozenRuntimeList: frozenBlocksRaw ?? [],
        insideComponentEditor: editStack.length > 0,
        scopeByNode: scopeAnalysis.scopeByNode,
        rootTriggerConnectedIds,
        scopeStartNodeIds: scopeAnalysis.scopeStartNodeIds,
        showTriggerLayer,
        showOrderLayer,
      }),
    [
      connectingSourceId,
      editStack.length,
      embedding,
      feedbackInputsByBlock,
      frozenBlockIds,
      frozenBlocksRaw,
      frozenRuntimeSet,
      rootTriggerConnectedIds,
      scopeAnalysis,
      selectedBlockIds,
      showOrderLayer,
      showTriggerLayer,
    ],
  )
  const nodesById = useMemo(() => new Map(nodes.map((node) => [node.id, node])), [nodes])
  const nodeIds = useMemo(() => embedding.nodes.map((node) => node.id), [embedding.nodes])
  const internalNodes = useInternalNodes(nodeIds)
  const nodeLookup = useMemo(
    () => new Map(internalNodes.map((node) => [node.id, node])),
    [internalNodes],
  )
  const visibleConnections = useMemo(() => {
    const result: ProjectConnection[] = []
    for (const scope of embedding.scopes) {
      const meta = scopeMetaByPrefix.get(scope.scopePrefix)
      if (!meta) {
        continue
      }
      for (const connection of scope.graph.connections) {
        const kind = meta.signalKinds.get(connection.id) ?? 'number'
        const visible =
          kind === 'trigger' ? showTriggerLayer : kind === 'bool' ? showBoolLayer : showDataLayer
        if (!visible) {
          continue
        }
        result.push({
          ...connection,
          id: makeScopedId(scope.scopePrefix, connection.id),
          from: {
            blockId: makeScopedId(scope.scopePrefix, connection.from.blockId),
            port: connection.from.port,
          },
          to: {
            blockId: makeScopedId(scope.scopePrefix, connection.to.blockId),
            port: connection.to.port,
          },
        })
      }
    }
    return result
  }, [embedding.scopes, scopeMetaByPrefix, showBoolLayer, showDataLayer, showTriggerLayer])

  useEffect(() => {
    if (!showOrderLayer && selectedOrderEdgeId) {
      selectOrderEdge(null)
    }
  }, [selectOrderEdge, selectedOrderEdgeId, showOrderLayer])

  const visibleOrderEdges = useMemo(() => {
    if (!showOrderLayer) {
      return []
    }
    const result: Edge[] = []
    for (const scope of embedding.scopes) {
      for (const orderEdge of scope.graph.orderEdges) {
        const scopedId = makeScopedId(scope.scopePrefix, orderEdge.id)
        result.push({
          id: `${ORDER_EDGE_UI_PREFIX}${scopedId}`,
          type: 'order',
          source: makeScopedId(scope.scopePrefix, orderEdge.from),
          sourceHandle: ORDER_SOURCE_HANDLE,
          target: makeScopedId(scope.scopePrefix, orderEdge.to),
          targetHandle: ORDER_TARGET_HANDLE,
          selected: selectedOrderEdgeId === scopedId,
          className: 'flow-edge flow-edge-order',
          markerEnd: 'flow-order-arrow',
          data: { orderEdge: true, scopedId, edgeStyle },
        })
      }
    }
    return result
  }, [edgeStyle, embedding.scopes, selectedOrderEdgeId, showOrderLayer])

  const edges = useMemo(() => {
    const built =
      edgeStyle === 'default'
        ? buildDefaultEdges(
            visibleConnections,
            selectedConnectionId,
            scopedSignalKinds,
            scopedFeedbackConnectionIds,
          )
        : buildRoutedEdges(
            visibleConnections,
            selectedConnectionId,
            nodeLookup as unknown as ReadonlyMap<string, RoutingNode>,
            scopedSignalKinds,
            scopedFeedbackConnectionIds,
          )
    const connectionEdges = built.map((edge) => {
      const signalKind = scopedSignalKinds.get(edge.id) ?? 'number'
      const markerEnd =
        signalKind === 'trigger'
          ? 'flow-trigger-arrow'
          : signalKind === 'bool'
            ? 'flow-bool-arrow'
            : 'flow-number-arrow'
      const blocked = frozenEdgeTargetIds.has(String(edge.target))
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
    return [...connectionEdges, ...visibleOrderEdges]
  }, [
    edgeStyle,
    frozenEdgeTargetIds,
    nodeLookup,
    scopedFeedbackConnectionIds,
    scopedSignalKinds,
    selectedConnectionId,
    visibleConnections,
    visibleOrderEdges,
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

  // 调试单步：高亮当前执行块及其输出连线，直接切换 DOM class，避免重建节点 / 连线。
  useLayoutEffect(() => {
    const root = containerRef.current
    if (!root) {
      return
    }
    const highlighted = root.querySelectorAll(
      '.flow-node-debug-current, .flow-node-debug-skipped, .flow-edge-debug-active',
    )
    for (const element of highlighted) {
      element.classList.remove(
        'flow-node-debug-current',
        'flow-node-debug-skipped',
        'flow-edge-debug-active',
      )
    }
    if (!debugStep) {
      return
    }
    const debugNodeId =
      [...nodesById.keys()]
        .filter(
          (candidate) =>
            debugStep.blockId === candidate || debugStep.blockId.endsWith(`::${candidate}`),
        )
        .sort((left, right) => right.length - left.length)[0] ?? debugTopBlockId
    if (!debugNodeId) {
      return
    }
    const target = findElementByData(root, '.flow-node[data-block-id', debugNodeId)
    target?.classList.add('flow-node-debug-current')
    if (debugStep.frozen) {
      target?.classList.add('flow-node-debug-skipped')
      return
    }
    for (const edge of edges) {
      if (edge.source !== debugNodeId) {
        continue
      }
      const edgeElement = findElementByData(root, '.react-flow__edge[data-id', edge.id)
      edgeElement?.classList.add('flow-edge-debug-active')
    }
  }, [debugStep, debugTopBlockId, edges, nodes, nodesById])

  const onNodesChange: OnNodesChange<BlockFlowNode> = useCallback(
    (changeset) => {
      const removed: string[] = []
      for (const change of changeset.toArray()) {
        if (change.type === 'position' && change.position) {
          const drag = nodesById.get(change.id)?.data.drag
          if (drag) {
            // 扁平框内子节点使用相对父框的坐标；不越过预览区左上角，右下可撑开组件框。
            const frameX = Math.max(change.position.x, drag.minX)
            const frameY = Math.max(change.position.y, drag.minY)
            updateBlockPosition(change.id, {
              x: frameX + drag.offsetX,
              y: frameY + drag.offsetY,
            })
          } else {
            updateBlockPosition(change.id, change.position)
          }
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
    [nodesById, removeBlocks, setBlockSelected, updateBlockPosition],
  )

  const onEdgesChange: OnEdgesChange<Edge> = useCallback(
    (changeset) => {
      const removedConnections: string[] = []
      const removedOrderEdges: string[] = []
      for (const change of changeset.toArray()) {
        const isOrderEdge = change.id.startsWith(ORDER_EDGE_UI_PREFIX)
        const localId = isOrderEdge ? change.id.slice(ORDER_EDGE_UI_PREFIX.length) : change.id
        if (change.type === 'remove') {
          if (isOrderEdge) {
            removedOrderEdges.push(localId)
          } else {
            removedConnections.push(change.id)
          }
        } else if (change.type === 'select') {
          if (isOrderEdge) {
            if (change.selected) {
              selectOrderEdge(localId)
            } else if (useProjectStore.getState().selectedOrderEdgeId === localId) {
              selectOrderEdge(null)
            }
          } else if (change.selected) {
            selectConnection(change.id)
          } else if (useProjectStore.getState().selectedConnectionId === change.id) {
            selectConnection(null)
          }
        }
      }
      if (removedConnections.length > 0 || removedOrderEdges.length > 0) {
        // 连接与顺序边使用不同的删除动作；批量时分别处理。
        if (removedConnections.length > 0) {
          removeConnections(removedConnections)
        }
        if (removedOrderEdges.length > 0) {
          removeOrderEdges(removedOrderEdges)
        }
      }
    },
    [removeConnections, removeOrderEdges, selectConnection, selectOrderEdge],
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
    const sourceResolved = resolveScopedBlock(state.project, state.editStack, connection.source)
    const targetResolved = resolveScopedBlock(state.project, state.editStack, connection.target)
    if (!sourceResolved || !targetResolved) {
      return false
    }
    if (sourceResolved.scopePrefix !== targetResolved.scopePrefix) {
      return false
    }
    const current = sourceResolved.graph
    const source = sourceResolved.block
    const target = targetResolved.block
    if (source.id === target.id) {
      return false
    }
    if (
      connection.sourceHandle === ORDER_SOURCE_HANDLE ||
      connection.targetHandle === ORDER_TARGET_HANDLE ||
      connection.sourceHandle === ORDER_TARGET_HANDLE ||
      connection.targetHandle === ORDER_SOURCE_HANDLE
    ) {
      if (
        connection.sourceHandle !== ORDER_SOURCE_HANDLE ||
        connection.targetHandle !== ORDER_TARGET_HANDLE
      ) {
        return false
      }
      return (
        checkOrderEdgeCandidate(
          current.blocks,
          current.connections,
          current.orderEdges ?? [],
          state.project.components,
          source.id,
          target.id,
        ) === null
      )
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
        (edge) => edge.to.blockId === target.id && edge.to.port === connection.targetHandle,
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
      const declaredKinds = current.component
        ? new Map(
            current.component.inputs.map((port) => [port.id, port.kind ?? ('number' as const)]),
          )
        : undefined
      const kinds = inferConnectionSignalKinds(
        current.blocks,
        current.connections,
        state.project.components,
        declaredKinds,
        state.project.functionModules ?? [],
      )
      const triggerIds = new Set(
        [...kinds.entries()].filter(([, kind]) => kind === 'trigger').map(([id]) => id),
      )
      const candidate: ProjectConnection = {
        id: '__candidate__',
        from: {
          blockId: source.id,
          port: connection.sourceHandle,
        },
        to: {
          blockId: target.id,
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
      if (
        connection.sourceHandle === ORDER_SOURCE_HANDLE &&
        connection.targetHandle === ORDER_TARGET_HANDLE
      ) {
        const state = useProjectStore.getState()
        const sourceResolved = resolveScopedBlock(state.project, state.editStack, connection.source)
        const targetResolved = resolveScopedBlock(state.project, state.editStack, connection.target)
        if (!sourceResolved || !targetResolved) {
          return
        }
        const current = sourceResolved.graph
        const error = checkOrderEdgeCandidate(
          current.blocks,
          current.connections,
          current.orderEdges ?? [],
          state.project.components,
          sourceResolved.block.id,
          targetResolved.block.id,
        )
        if (error) {
          pushNotice(error, 'warning')
          return
        }
        addOrderEdge(connection.source, connection.target)
        return
      }
      addConnection({
        id: createId('c'),
        from: { blockId: connection.source, port: connection.sourceHandle ?? 'y' },
        to: { blockId: connection.target, port: connection.targetHandle ?? 'u' },
      })
    },
    [addConnection, addOrderEdge, isValidConnection, pushNotice],
  )

  const connectToNode = useCallback(
    (sourceBlockId: string, sourcePort: string, targetId: string): boolean => {
      if (useEngineStore.getState().status.running) {
        return false
      }
      const state = useProjectStore.getState()
      const sourceResolved = resolveScopedBlock(state.project, state.editStack, sourceBlockId)
      const targetResolved = resolveScopedBlock(state.project, state.editStack, targetId)
      if (!sourceResolved || !targetResolved) {
        return false
      }
      if (sourceResolved.scopePrefix !== targetResolved.scopePrefix) {
        return false
      }
      const current = sourceResolved.graph
      const source = sourceResolved.block
      const target = targetResolved.block
      if (source.id === target.id) {
        return false
      }
      if (sourcePort === ORDER_SOURCE_HANDLE) {
        const orderError = checkOrderEdgeCandidate(
          current.blocks,
          current.connections,
          current.orderEdges ?? [],
          state.project.components,
          source.id,
          target.id,
        )
        if (orderError) {
          pushNotice(orderError, 'warning')
          return false
        }
        addOrderEdge(sourceBlockId, targetId)
        return true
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
        source: sourceBlockId,
        target: targetId,
        sourceHandle: sourcePort,
        targetHandle: freeInput.id,
      }
      if (!isValidConnection(candidate)) {
        return false
      }
      addConnection({
        id: createId('c'),
        from: { blockId: sourceBlockId, port: sourcePort },
        to: { blockId: targetId, port: freeInput.id },
      })
      return true
    },
    [addConnection, addOrderEdge, isValidConnection, pushNotice],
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
    (event: DragEvent<HTMLElement>) => {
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

  const onDragOver = useCallback((event: DragEvent<HTMLElement>) => {
    event.preventDefault()
    event.dataTransfer.dropEffect = 'move'
  }, [])

  return (
    <section
      className={`canvas${showDataLayer ? '' : ' canvas-hide-data-layer'}${
        showBoolLayer ? '' : ' canvas-hide-bool-layer'
      }${showTriggerLayer ? '' : ' canvas-hide-trigger-layer'}${
        showOrderLayer ? '' : ' canvas-hide-order-layer'
      }${
        showTriggerLayer && !showDataLayer && !showBoolLayer ? ' canvas-trigger-only' : ''
      }`}
      aria-label="画布"
      ref={containerRef}
      onDrop={onDrop}
      onDragOver={onDragOver}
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
          <marker
            id="flow-order-arrow"
            viewBox="0 0 10 10"
            refX="9"
            refY="5"
            markerWidth="8"
            markerHeight="8"
            orient="auto-start-reverse"
          >
            <path d="M10 5 L1 1 L3.2 5 L1 9 Z" fill="#94a3b8" />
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
        onEdgeClick={(_event, edge) => {
          if (edge.id.startsWith(ORDER_EDGE_UI_PREFIX)) {
            selectOrderEdge(edge.id.slice(ORDER_EDGE_UI_PREFIX.length))
          } else {
            selectConnection(edge.id)
          }
        }}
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
          const clicked = resolveScopedBlock(state.project, state.editStack, node.id)?.block
          const clickable =
            clicked?.type === 'component' || clicked?.type === FUNCTION_CALL_BLOCK_TYPE
          if (!clicked || !clickable) {
            lastNodeClick.current = null
            return
          }
          const now = Date.now()
          const previous = lastNodeClick.current
          if (previous && previous.id === node.id && now - previous.time < 400) {
            lastNodeClick.current = null
            if (clicked.type === 'component') {
              const componentId =
                typeof clicked.params.componentId === 'string' ? clicked.params.componentId : ''
              if (componentId) {
                enterComponent(componentId)
              }
              return
            }
            if (running) {
              pushNotice('运行中不可编辑函数对象，请先暂停', 'warning')
              return
            }
            const resolved = resolveFunctionCall(clicked, state.project.functionModules ?? [])
            if (!resolved) {
              pushNotice('找不到该节点对应的函数对象定义，无法打开编辑界面', 'warning')
              return
            }
            setFunctionEditorModule(structuredClone(resolved.module))
          } else {
            lastNodeClick.current = { id: node.id, time: now }
          }
        }}
        onPaneClick={() => {
          lastNodeClick.current = null
          cancelConnection()
          selectBlocks([])
          selectConnection(null)
          selectOrderEdge(null)
        }}
        connectOnClick={false}
        onNodeDragStart={beginEdit}
        onNodeDragStop={endEdit}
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
          <div className="canvas-empty-actions" onPointerDown={(event) => event.stopPropagation()}>
            <button
              className="btn btn-small btn-primary"
              type="button"
              onClick={(event) => {
                event.stopPropagation()
                openTutorial()
              }}
            >
              新手教程
            </button>
            {emptyActions && (
              <>
                <button
                  className="btn btn-small"
                  type="button"
                  data-testid="empty-open-project"
                  onClick={(event) => {
                    event.stopPropagation()
                    emptyActions.onOpenProject()
                  }}
                >
                  打开工程
                </button>
                <button
                  className="btn btn-small"
                  type="button"
                  data-testid="empty-open-examples"
                  onClick={(event) => {
                    event.stopPropagation()
                    emptyActions.onOpenExamples()
                  }}
                >
                  打开示例库
                </button>
              </>
            )}
          </div>
          {emptyActions && emptyActions.recent.length > 0 && (
            <div
              className="canvas-empty-recent"
              data-testid="empty-recent-projects"
              onPointerDown={(event) => event.stopPropagation()}
            >
              <span className="canvas-empty-recent-label">最近工程</span>
              {emptyActions.recent.slice(0, 3).map((entry) => (
                <button
                  key={entry.id}
                  className="canvas-empty-recent-item"
                  type="button"
                  title={entry.fileName ?? entry.name}
                  onClick={(event) => {
                    event.stopPropagation()
                    emptyActions.onOpenRecent(entry.id)
                  }}
                >
                  {entry.name}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {debugStep && (
        <div
          className={`canvas-debug-bar${debugStep.frozen ? ' is-skipped' : ''}`}
          data-testid="canvas-debug-bar"
          role="status"
        >
          <span className="canvas-debug-badge">{debugStep.frozen ? '跳过' : '调试单步'}</span>
          <span className="canvas-debug-progress">
            tick {debugStep.tick} · 第 {debugStep.index}/{debugStep.total} 块
          </span>
          <strong className="canvas-debug-block">{debugStep.blockName}</strong>
          <span
            className={`canvas-debug-state${debugStep.frozen ? ' is-frozen' : ''}${
              debugStep.tickCompleted ? ' is-complete' : ''
            }`}
          >
            {debugStep.frozen ? '跳过' : debugStep.tickCompleted ? '本 tick 完成' : '已执行'}
          </span>
          <span className="canvas-debug-outputs">
            {Object.entries(debugStep.outputs).map(([portId, value]) => (
              <span key={portId}>
                <em>{debugStep.outputLabels[portId] ?? portId}</em> = {formatDebugValue(value)}
              </span>
            ))}
          </span>
          <span className="canvas-debug-actions">
            <button type="button" className="btn btn-small" onClick={() => void debugStepEngine()}>
              下一块
            </button>
            <button type="button" className="btn btn-small" onClick={() => void clearDebugEngine()}>
              退出
            </button>
          </span>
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
            title="触发流层（执行触发作用域）：显示/隐藏触发连线与端口；触发有效时执行，为 0 时跳过；每个触发输入只允许一个来源，触发线不允许回边成环"
            onClick={toggleTriggerLayer}
          >
            <span className="flow-layer-swatch flow-layer-swatch-trigger" aria-hidden="true" />
            触发流层
          </button>
          <button
            type="button"
            className={`flow-layer-btn${showOrderLayer ? ' is-on' : ''}`}
            aria-pressed={showOrderLayer}
            title="顺序层：显示/隐藏顺序约束连线与顺序句柄；顺序约束只控制执行先后，不传数据、不触发、不传播冻结"
            onClick={toggleOrderLayer}
          >
            <span className="flow-layer-swatch flow-layer-swatch-order" aria-hidden="true" />
            顺序层
          </button>
        </div>
        <span>
          {pendingConnection
            ? pendingConnection.port === ORDER_SOURCE_HANDLE
              ? '已选择顺序起点：点击目标节点创建顺序约束（Esc 取消）'
              : '已选择起点：点击目标节点完成连线（Esc 取消）'
            : selectedOrderEdgeId
              ? '顺序约束已选中 · Delete 删除'
              : selectedConnectionId
                ? '连线已选中 · Delete 删除'
                : '拖动端口或点击端口连线'}
        </span>
        <span>
          元件 {graph.blocks.length} · 连线 {graph.connections.length} · 顺序{' '}
          {graph.orderEdges?.length ?? 0}
        </span>
      </div>
      {functionEditorModule && (
        <FunctionModuleDialog
          initial={functionEditorModule}
          isBuiltin={isBuiltinFunctionModuleId(functionEditorModule.id)}
          onSave={(module) => {
            saveFunctionModuleEdits(module)
            setFunctionEditorModule(null)
          }}
          onClose={() => setFunctionEditorModule(null)}
        />
      )}
    </section>
  )
}

export default function Canvas({ emptyActions }: { emptyActions?: CanvasEmptyActions }) {
  return (
    <ReactFlowProvider>
      <CanvasInner emptyActions={emptyActions} />
    </ReactFlowProvider>
  )
}
