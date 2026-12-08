import { useCallback, useEffect, useMemo, type DragEvent } from 'react'
import {
  Background,
  BackgroundVariant,
  Controls,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Connection,
  type Edge,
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
import BlockNode, { type BlockFlowNode } from './nodes/BlockNode'

const nodeTypes = { block: BlockNode }

const edgeStyle = { stroke: 'var(--edge-color)', strokeWidth: 1.5 }

function buildNodes(blocks: BlockInstance[], selectedBlockId: string | null): BlockFlowNode[] {
  return blocks.map((block) => ({
    id: block.id,
    type: 'block',
    position: block.position,
    data: { blockId: block.id },
    selected: block.id === selectedBlockId,
  }))
}

function buildEdges(connections: ProjectConnection[]): Edge[] {
  return connections.map((connection) => ({
    id: connection.id,
    source: connection.from.blockId,
    sourceHandle: connection.from.port,
    target: connection.to.blockId,
    targetHandle: connection.to.port,
    style: edgeStyle,
  }))
}

function CanvasInner() {
  const project = useProjectStore((state) => state.project)
  const selectedBlockId = useProjectStore((state) => state.selectedBlockId)
  const addBlock = useProjectStore((state) => state.addBlock)
  const removeBlocks = useProjectStore((state) => state.removeBlocks)
  const updateBlockPosition = useProjectStore((state) => state.updateBlockPosition)
  const addConnection = useProjectStore((state) => state.addConnection)
  const removeConnections = useProjectStore((state) => state.removeConnections)
  const selectBlock = useProjectStore((state) => state.selectBlock)
  const beginEdit = useProjectStore((state) => state.beginEdit)
  const endEdit = useProjectStore((state) => state.endEdit)
  const running = useEngineStore((state) => state.status.running)
  const fitViewRequest = useProjectStore((state) => state.fitViewRequest)
  const theme = useThemeStore((state) => state.theme)
  const lightTheme = theme === 'light'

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
    () => buildNodes(project.blocks, selectedBlockId),
    [project.blocks, selectedBlockId],
  )
  const edges = useMemo(() => buildEdges(project.connections), [project.connections])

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
      const removed = changeset
        .toArray()
        .filter((change) => change.type === 'remove')
        .map((change) => change.id)
      if (removed.length > 0) {
        removeConnections(removed)
      }
    },
    [removeConnections],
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
        onNodeClick={(_event, node) => selectBlock(node.id)}
        onPaneClick={() => selectBlock(null)}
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
            nodeColor={lightTheme ? '#c7d2de' : '#2a3342'}
            maskColor={lightTheme ? 'rgba(255, 255, 255, 0.72)' : 'rgba(6, 9, 13, 0.72)'}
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
        <span>缩放 · 平移 · 小地图</span>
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
