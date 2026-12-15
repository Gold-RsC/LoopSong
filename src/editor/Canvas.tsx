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
import { getDefinitionForBlock } from '../components/definitions'
import { loadLocalComponents } from '../components/library'
import { builtinComponents } from '../components/presets'
import { loadLocalFunctions } from '../functions/library'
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
import BlockNode, { type BlockFlowNode } from './nodes/BlockNode'
import { usePlacementContext } from './placement'

const nodeTypes = { block: BlockNode }
const edgeTypes = { routed: RoutedEdge }

function buildNodes(
  blocks: BlockInstance[],
  selectedBlockIds: string[],
  connectingSourceId: string | null,
): BlockFlowNode[] {
  const selected = new Set(selectedBlockIds)
  return blocks.map((block) => ({
    id: block.id,
    type: 'block',
    position: block.position,
    data: { blockId: block.id, connecting: block.id === connectingSourceId },
    selected: selected.has(block.id),
  }))
}

function buildDefaultEdges(
  connections: ProjectConnection[],
  selectedConnectionId: string | null,
): Edge[] {
  return connections.map((connection) => ({
    id: connection.id,
    source: connection.from.blockId,
    sourceHandle: connection.from.port,
    target: connection.to.blockId,
    targetHandle: connection.to.port,
    selected: connection.id === selectedConnectionId,
  }))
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
  const fitViewRequest = useProjectStore((state) => state.fitViewRequest)
  const theme = useThemeStore((state) => state.theme)
  const edgeStyle = useViewStore((state) => state.edgeStyle)
  const showGrid = useViewStore((state) => state.showGrid)
  const snapToGrid = useViewStore((state) => state.snapToGrid)
  const showMiniMap = useViewStore((state) => state.showMiniMap)
  const zoomOnScroll = useViewStore((state) => state.zoomOnScroll)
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

  const nodes = useMemo(
    () => buildNodes(graph.blocks, selectedBlockIds, connectingSourceId),
    [connectingSourceId, graph.blocks, selectedBlockIds],
  )
  const nodeIds = useMemo(() => graph.blocks.map((block) => block.id), [graph.blocks])
  const internalNodes = useInternalNodes(nodeIds)
  const nodeLookup = useMemo(
    () => new Map(internalNodes.map((node) => [node.id, node])),
    [internalNodes],
  )
  const edges = useMemo(() => {
    if (edgeStyle === 'default') {
      return buildDefaultEdges(graph.connections, selectedConnectionId)
    }
    return buildRoutedEdges(
      graph.connections,
      selectedConnectionId,
      nodeLookup as unknown as ReadonlyMap<string, RoutingNode>,
    )
  }, [edgeStyle, graph.connections, nodeLookup, selectedConnectionId])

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
    const sourceDefinition = getDefinitionForBlock(source, state.project.components)
    const targetDefinition = getDefinitionForBlock(target, state.project.components)
    if (!sourceDefinition || !targetDefinition) {
      return false
    }
    if (!sourceDefinition.outputs.some((port) => port.id === connection.sourceHandle)) {
      return false
    }
    if (!targetDefinition.inputs.some((port) => port.id === connection.targetHandle)) {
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
      const sourceDefinition = getDefinitionForBlock(source, state.project.components)
      const targetDefinition = getDefinitionForBlock(target, state.project.components)
      if (!sourceDefinition || !targetDefinition) {
        return false
      }
      if (!sourceDefinition.outputs.some((port) => port.id === sourcePort)) {
        return false
      }

      const usedPorts = new Set(
        current.connections
          .filter((connection) => connection.to.blockId === target.id)
          .map((connection) => connection.to.port),
      )
      const freeInput = targetDefinition.inputs.find((port) => !usedPorts.has(port.id))
      if (!freeInput) {
        pushNotice(`「${target.name}」没有空闲输入端口`, 'warning')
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
    <section className="canvas" aria-label="画布" ref={containerRef}>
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
        <span>
          {pendingConnection
            ? '已选择起点：点击目标节点完成连线（Esc 取消）'
            : selectedConnectionId
              ? '连线已选中 · Delete 删除'
              : '连线：拖到端口 / 节点，或点击输出手柄再点目标节点'}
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
