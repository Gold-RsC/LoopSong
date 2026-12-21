import {
  BaseEdge,
  EdgeLabelRenderer,
  getBezierPath,
  getSmoothStepPath,
  type EdgeProps,
} from '@xyflow/react'

export default function OrderEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  selected,
  markerEnd,
  interactionWidth = 20,
  data,
}: EdgeProps) {
  const curveStyle = data?.edgeStyle === 'default' ? 'default' : 'orthogonal'
  const [path, labelX, labelY] =
    curveStyle === 'default'
      ? getBezierPath({
          sourceX,
          sourceY,
          sourcePosition,
          targetX,
          targetY,
          targetPosition,
        })
      : getSmoothStepPath({
          sourceX,
          sourceY,
          targetX,
          targetY,
          sourcePosition,
          targetPosition,
          borderRadius: 8,
        })
  return (
    <>
      <BaseEdge
        id={id}
        path={path}
        markerEnd={markerEnd}
        interactionWidth={interactionWidth}
        className={`react-flow__edge-path flow-edge-order-path${selected ? ' selected' : ''}`}
      />
      <EdgeLabelRenderer>
        <div
          className="order-edge-label"
          title="源节点先执行，目标节点后执行"
          style={{
            transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`,
          }}
        >
          <span aria-hidden="true">先 → 后</span>
        </div>
      </EdgeLabelRenderer>
    </>
  )
}
