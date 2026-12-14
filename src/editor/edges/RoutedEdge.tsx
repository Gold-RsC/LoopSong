import { BaseEdge, getSmoothStepPath, type EdgeProps } from '@xyflow/react'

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
  const path =
    routed ??
    getSmoothStepPath({
      sourceX,
      sourceY,
      targetX,
      targetY,
      sourcePosition,
      targetPosition,
      borderRadius: 8,
    })[0]

  return (
    <BaseEdge
      id={id}
      path={path}
      markerEnd={markerEnd}
      style={style}
      interactionWidth={interactionWidth}
      className={`react-flow__edge-path ${routed ? 'edge-routed' : 'edge-fallback'}${selected ? ' selected' : ''}`}
    />
  )
}
