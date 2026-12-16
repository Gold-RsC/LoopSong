import {
  BaseEdge,
  EdgeLabelRenderer,
  getBezierPath,
  getSmoothStepPath,
  type EdgeProps,
} from '@xyflow/react'

export default function RoutedEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  selected,
  style,
  markerEnd,
  interactionWidth = 20,
  data,
}: EdgeProps) {
  const routed = typeof data?.path === 'string' ? data.path : null
  const bezier = data?.style === 'default'
  const path =
    routed ??
    (bezier
      ? getBezierPath({
          sourceX,
          sourceY,
          sourcePosition,
          targetX,
          targetY,
          targetPosition,
        })[0]
      : getSmoothStepPath({
          sourceX,
          sourceY,
          targetX,
          targetY,
          sourcePosition,
          targetPosition,
          borderRadius: 8,
        })[0])
  const signalKind =
    data?.signalKind === 'trigger' || data?.signalKind === 'bool' ? data.signalKind : 'number'
  const feedback = data?.feedback === true
  const midpoint =
    data?.midpoint && typeof data.midpoint === 'object'
      ? (data.midpoint as { x: number; y: number })
      : { x: (sourceX + targetX) / 2, y: (sourceY + targetY) / 2 }

  return (
    <>
      <BaseEdge
        id={id}
        path={path}
        markerEnd={markerEnd}
        style={style}
        interactionWidth={interactionWidth}
        className={`react-flow__edge-path ${routed ? 'edge-routed' : 'edge-fallback'}${selected ? ' selected' : ''}`}
      />
      <path
        d={path}
        className={`flow-edge-pulse flow-edge-pulse-${signalKind}`}
        fill="none"
        aria-hidden="true"
      />
      {feedback && (
        <EdgeLabelRenderer>
          <div
            className="flow-edge-badge"
            style={{
              transform: `translate(-50%, -50%) translate(${midpoint.x}px, ${midpoint.y}px)`,
            }}
            title="反馈回边：读取上一 tick 的快照（延迟 1 tick）"
          >
            z⁻¹
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  )
}
