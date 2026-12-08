import { useCallback, useEffect, useMemo, type DragEvent } from 'react'
import {
  Background,
  BackgroundVariant,
  Controls,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  useConnection,
  useReactFlow,
  type Connection,
  type Edge,
  type FinalConnectionState,
  type IsValidConnection,
  type OnEdgesChange,
  type OnNodesChange,
} from '@xyflow/react'
import { getBlockDefinition } from '../blocks/catalog'
import { createId } from '../lib/id'
import type { BlockInstance, Connection as ProjectConnection } from '../schema/project'
import { useEngineStore } from '../store/engineStore'
import { useProjectStore } from '../store/projectStore'
import { useThemeStore } from '../store/themeStore'
import { useUiStore } from '../store/uiStore'
import BlockNode, { type BlockFlowNode } from './nodes/BlockNode'

const nodeTypes = { block: BlockNode }

function buildNodes(
  blocks: BlockInstance[],
  selectedBlockId: string | null,
  connectingSourceId: string | null,
): BlockFlowNode[] {
  return blocks.map((block) => ({
    id: block.id,
    type: 'block',
    position: block.position,
    data: { blockId: block.id, connecting: block.id === connectingSourceId },
    selected: block.id === selectedBlockId,
  }))
}

function buildEdges(connections: ProjectConnection[], selectedConnectionId: string | null): Edge[] {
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
  const selectedBlockId = useProjectStore((state) => state.selectedBlockId)
  const selectedConnectionId = useProjectStore((state) => state.selectedConnectionId)
  const pendingConnection = useProjectStore((state) => state.pendingConnection)
  const addBlock = useProjectStore((state) => state.addBlock)
  const removeBlocks = useProjectStore((state) => state.removeBlocks)
  const updateBlockPosition = useProjectStore((state) => state.updateBlockPosition)
  const addConnection = useProjectStore((state) => state.addConnection)
  const removeConnections = useProjectStore((state) => state.removeConnections)
  const selectBlock = useProjectStore((state) => state.selectBlock)
  const selectConnection = useProjectStore((state) => state.selectConnection)
  const cancelConnection = useProjectStore((state) => state.cancelConnection)
  const beginEdit = useProjectStore((state) => state.beginEdit)
  const endEdit = useProjectStore((state) => state.endEdit)
  const running = useEngineStore((state) => state.status.running)
  const fitViewRequest = useProjectStore((state) => state.fitViewRequest)
  const theme = useThemeStore((state) => state.theme)
  const pushNotice = useUiStore((state) => state.pushNotice)
  const lightTheme = theme === 'light'
  const connectionState = useConnection()
  const dragConnectingSourceId = connectionState.inProgress
    ? (connectionState.fromNode?.id ?? null)
    : null
  const connectingSourceId = dragConnectingSourceId ?? pendingConnection?.blockId ?? null

  const { screenToFlowPosition, fitView } = useReactFlow<BlockFlowNode>()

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
    () => buildNodes(project.blocks, selectedBlockId, connectingSourceId),
    [connectingSourceId, project.blocks, selectedBlockId],
  )
  const edges = useMemo(
    () => buildEdges(project.connections, selectedConnectionId),
    [project.connections, selectedConnectionId],
  )

  const onNodesChange: OnNodesChange<BlockFlowNode> = useCallback(
    (changeset) => {
      const removed: string[] = []
      for (const change of changeset.toArray()) {
        if (change.type === 'position' && change.position) {
          updateBlockPosition(change.id, change.position)
        } else if (change.type === 'remove') {
          removed.push(change.id)
        } else if (change.type === 'select') {
          if (change.selected) {
            selectBlock(change.id)
          } else if (useProjectStore.getState().selectedBlockId === change.id) {
            selectBlock(null)
          }
        }
      }
      if (removed.length > 0) {
        removeBlocks(removed)
      }
    },
    [removeBlocks, selectBlock, updateBlockPosition],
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
    const current = useProjectStore.getState().project
    const source = current.blocks.find((block) => block.id === connection.source)
    const target = current.blocks.find((block) => block.id === connection.target)
    if (!source || !target) {
      return false
    }
    const sourceDefinition = getBlockDefinition(source.type)
    const targetDefinition = getBlockDefinition(target.type)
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
      const current = useProjectStore.getState().project
      const source = current.blocks.find((block) => block.id === sourceBlockId)
      const target = current.blocks.find((block) => block.id === targetId)
      if (!source || !target || source.id === target.id) {
        return false
      }
      const sourceDefinition = getBlockDefinition(source.type)
      const targetDefinition = getBlockDefinition(target.type)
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
      const type = event.dataTransfer.getData('application/x-sim-block')
      if (!type) {
        return
      }
      const position = screenToFlowPosition({ x: event.clientX, y: event.clientY })
      addBlock(type, position)
    },
    [addBlock, running, screenToFlowPosition],
  )

  const onDragOver = useCallback((event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    event.dataTransfer.dropEffect = 'move'
  }, [])

  return (
    <section className="canvas" aria-label="画布">
      <ReactFlow<BlockFlowNode, Edge>
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={onConnect}
        onConnectEnd={handleConnectEnd}
        onEdgeClick={(_event, edge) => selectConnection(edge.id)}
        onNodeClick={(_event, node) => {
          if (pendingConnection) {
            if (pendingConnection.blockId === node.id) {
              cancelConnection()
              return
            }
            const connected = connectToNode(
              pendingConnection.blockId,
              pendingConnection.port,
              node.id,
            )
            cancelConnection()
            if (connected) {
              return
            }
          }
          selectBlock(node.id)
        }}
        onPaneClick={() => {
          cancelConnection()
          selectBlock(null)
          selectConnection(null)
        }}
        connectOnClick={false}
        onNodeDragStart={beginEdit}
        onNodeDragStop={endEdit}
        onDrop={onDrop}
        onDragOver={onDragOver}
        isValidConnection={isValidConnection}
        fitView
        fitViewOptions={{ padding: '8%', maxZoom: 1.2 }}
        minZoom={0.2}
        maxZoom={2}
        snapToGrid
        snapGrid={[16, 16]}
        deleteKeyCode={null}
        nodesDraggable={!running}
        nodesConnectable={!running}
        edgesReconnectable={!running}
        proOptions={{ hideAttribution: false }}
      >
        <Background
          variant={BackgroundVariant.Dots}
          gap={22}
          size={1}
          color={lightTheme ? '#c6d2e2' : '#1e2632'}
        />
        <Controls position="bottom-right" showInteractive={false} />
        {project.blocks.length > 0 && (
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

      {project.blocks.length === 0 && (
        <div className="canvas-empty" aria-hidden="true">
          <div className="canvas-empty-graphic">
            <span className="node-node" />
            <span className="node-link" />
            <span className="node-node" />
          </div>
          <h2>空白画布</h2>
          <p>从左侧元件库拖入元件并连线，或单击元件快速添加</p>
          <span className="badge">所有连线含 1 tick 延迟</span>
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
          元件 {project.blocks.length} · 连线 {project.connections.length}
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
