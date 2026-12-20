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
import { clearDebugEngine, debugStepEngine } from '../engine/client'
import { createId } from '../lib/id'
import type { BlockInstance, Connection as ProjectConnection } from '../schema/project'
import { hasTriggerConnection } from '../schema/ports'
import { wouldCreateTriggerCycle } from '../schema/triggerCycles'
import { useEngineStore } from '../store/engineStore'
import { resolveFrozenBlockIds } from '../lib/frozenBlocks'
import type { RecentProjectSummary } from '../store/fileStorage'
import { currentGraphOf, useProjectStore } from '../store/projectStore'
import { useThemeStore } from '../store/themeStore'
import { useUiStore } from '../store/uiStore'
import { useTutorialStore } from '../store/tutorialStore'
import { useViewStore } from '../store/viewStore'
import RoutedEdge from './edges/RoutedEdge'
import { buildRoutedEdges, type RoutingNode } from './edges/routing'
import { detectFeedbackEdges, type FeedbackInput } from './feedbackEdges'
import { componentBlockSize } from '../layout/componentFrame'
import type { ComponentDefinition, FunctionModuleDefinition } from '../schema/project'
import BlockNode, { type BlockFlowNode } from './nodes/BlockNode'
import { usePlacementContext } from './placement'

const nodeTypes = { block: BlockNode }
const edgeTypes = { routed: RoutedEdge, flowDefault: RoutedEdge }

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

function buildNodes(
  blocks: BlockInstance[],
  selectedBlockIds: string[],
  connectingSourceId: string | null,
  feedbackInputsByBlock: ReadonlyMap<string, FeedbackInput[]> | undefined,
  frozenBlockIds: ReadonlySet<string>,
  scopeByNode: ReadonlyMap<string, ScopeInfo>,
  triggerConnectedIds: ReadonlySet<string>,
  scopeStartNodeIds: ReadonlySet<string>,
  showTriggerLayer: boolean,
  components: ComponentDefinition[],
  functionModules: FunctionModuleDefinition[],
): BlockFlowNode[] {
  const selected = new Set(selectedBlockIds)
  return blocks.map((block) => {
    const scope = showTriggerLayer ? scopeByNode.get(block.id) : undefined
    const showScopeBar = Boolean(
      scope && triggerConnectedIds.has(block.id) && scopeStartNodeIds.has(block.id),
    )
    const size = componentBlockSize(block, components, {
      includeDone: triggerConnectedIds.has(block.id),
      functionModules,
    })
    return {
      id: block.id,
      type: 'block',
      position: block.position,
      ...(size.layout ? { style: { width: size.width, height: size.height } } : {}),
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

  const frozenBlockIds = useMemo(
    () =>
      resolveFrozenBlockIds(
        graph.blocks.map((block) => block.id),
        frozenBlocksRaw,
        editStack.length > 0,
      ),
    [editStack.length, frozenBlocksRaw, graph.blocks],
  )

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
      buildNodes(
        graph.blocks,
        selectedBlockIds,
        connectingSourceId,
        feedbackInputsByBlock,
        frozenBlockIds,
        scopeAnalysis.scopeByNode,
        triggerConnectedIds,
        scopeAnalysis.scopeStartNodeIds,
        showTriggerLayer,
        project.components,
        project.functionModules ?? [],
      ),
    [
      connectingSourceId,
      feedbackInputsByBlock,
      frozenBlockIds,
      graph.blocks,
      project.components,
      project.functionModules,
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
    if (!debugTopBlockId || !debugStep) {
      return
    }
    const target = findElementByData(root, '.flow-node[data-block-id', debugTopBlockId)
    target?.classList.add('flow-node-debug-current')
    if (debugStep.frozen) {
      target?.classList.add('flow-node-debug-skipped')
      return
    }
    for (const connection of graph.connections) {
      if (connection.from.blockId !== debugTopBlockId) {
        continue
      }
      const edge = findElementByData(root, '.react-flow__edge[data-id', connection.id)
      edge?.classList.add('flow-edge-debug-active')
    }
  }, [debugStep, debugTopBlockId, edges, graph.connections, nodes])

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
                <em>{portId === '__done' ? '完成' : portId}</em> = {formatDebugValue(value)}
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

export default function Canvas({ emptyActions }: { emptyActions?: CanvasEmptyActions }) {
  return (
    <ReactFlowProvider>
      <CanvasInner emptyActions={emptyActions} />
    </ReactFlowProvider>
  )
}
