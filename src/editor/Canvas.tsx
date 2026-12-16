import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, type DragEvent } from 'react'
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
import { inferSignalTypes } from '../components/signalTypes'
import { loadLocalComponents } from '../components/library'
import { builtinComponents } from '../components/presets'
import { loadLocalFunctions } from '../functions/library'
import { findBuiltinFunctionModule } from '../functions/builtinModules'
import { loadLocalFunctionModules } from '../functions/moduleLibrary'
import { builtinFunctions } from '../functions/presets'
import { createId } from '../lib/id'
import type { BlockInstance, Connection as ProjectConnection } from '../schema/project'
import { useEngineStore } from '../store/engineStore'
import { currentGraphOf, useProjectStore } from '../store/projectStore'
import { useThemeStore } from '../store/themeStore'
import { useUiStore } from '../store/uiStore'
import { useViewStore } from '../store/viewStore'
import RoutedEdge from './edges/RoutedEdge'
import { buildRoutedEdges, type RoutingNode } from './edges/routing'
import { detectFeedbackEdges, type FeedbackInput } from './feedbackEdges'
import BlockNode, { type BlockFlowNode } from './nodes/BlockNode'
import { usePlacementContext } from './placement'

const nodeTypes = { block: BlockNode }
const edgeTypes = { routed: RoutedEdge, flowDefault: RoutedEdge }

function buildNodes(
  blocks: BlockInstance[],
  selectedBlockIds: string[],
  connectingSourceId: string | null,
  feedbackInputsByBlock?: ReadonlyMap<string, FeedbackInput[]>,
  frozenBlockIds: ReadonlySet<string> = new Set(),
): BlockFlowNode[] {
  const selected = new Set(selectedBlockIds)
  return blocks.map((block) => ({
    id: block.id,
    type: 'block',
    position: block.position,
    data: {
      blockId: block.id,
      connecting: block.id === connectingSourceId,
      feedbackInputs: feedbackInputsByBlock?.get(block.id),
      frozen: frozenBlockIds.has(block.id),
    },
    selected: selected.has(block.id),
  }))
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
  const lightTheme = theme === 'light'
  const placementRef = usePlacementContext()
  const containerRef = useRef<HTMLElement | null>(null)
  const lastComponentClick = useRef<{ id: string; time: number } | null>(null)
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

  const nodes = useMemo(
    () =>
      buildNodes(
        graph.blocks,
        selectedBlockIds,
        connectingSourceId,
        feedbackInputsByBlock,
        frozenBlockIds,
      ),
    [connectingSourceId, feedbackInputsByBlock, frozenBlockIds, graph.blocks, selectedBlockIds],
  )
  const nodeIds = useMemo(() => graph.blocks.map((block) => block.id), [graph.blocks])
  const internalNodes = useInternalNodes(nodeIds)
  const nodeLookup = useMemo(
    () => new Map(internalNodes.map((node) => [node.id, node])),
    [internalNodes],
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
    const definitions = new Map(
      graph.blocks.map((block) => [
        block.id,
        getDefinitionForBlock(block, project.components, project.functionModules ?? []),
      ]),
    )
    const result = new Map<string, 'number' | 'bool' | 'trigger'>()
    for (const connection of graph.connections) {
      const sourceType = signalTypes.get(`${connection.from.blockId}:${connection.from.port}`)
      const targetDefinition = definitions.get(connection.to.blockId)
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
  }, [graph.blocks, graph.connections, project.components, project.functionModules, signalTypes])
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
    )
    const targetDefinition = getDefinitionForBlock(
      target,
      state.project.components,
      state.project.functionModules ?? [],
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
    return !current.connections.some(
      (edge) => edge.to.blockId === connection.target && edge.to.port === connection.targetHandle,
    )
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
      )
      const targetDefinition = getDefinitionForBlock(
        target,
        state.project.components,
        state.project.functionModules ?? [],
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
        <div className="canvas-empty" aria-hidden="true">
          <div className="canvas-empty-graphic">
            <span className="node-node" />
            <span className="node-link" />
            <span className="node-node" />
          </div>
          <h2>空白画布</h2>
          <p>从左侧元件库拖入元件并连线，或单击元件快速添加</p>
          <span className="badge">无环连线同 tick 传播 · 反馈回边保留上一拍</span>
        </div>
      )}

      <div className="canvas-statusbar">
        <div className="flow-layer-controls" role="group" aria-label="流图层">
          <button
            type="button"
            className={`flow-layer-btn${showDataLayer ? ' is-on' : ''}`}
            aria-pressed={showDataLayer}
            title="数据流层（数值数据流）：显示/隐藏数值数据连线与端口；上游数值更新沿数据边触发下游重算"
            onClick={toggleDataLayer}
          >
            <span className="flow-layer-swatch flow-layer-swatch-data" aria-hidden="true" />
            数据流层
          </button>
          <button
            type="button"
            className={`flow-layer-btn${showBoolLayer ? ' is-on' : ''}`}
            aria-pressed={showBoolLayer}
            title="bool 流层（布尔信号）：显示/隐藏布尔连线与端口；表示逻辑 0 / 1 的比较与逻辑运算"
            onClick={toggleBoolLayer}
          >
            <span className="flow-layer-swatch flow-layer-swatch-bool" aria-hidden="true" />
            bool层
          </button>
          <button
            type="button"
            className={`flow-layer-btn${showTriggerLayer ? ' is-on' : ''}`}
            aria-pressed={showTriggerLayer}
            title="触发流层（执行触发门控）：显示/隐藏触发连线与端口；高电平执行，低电平冻结"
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
