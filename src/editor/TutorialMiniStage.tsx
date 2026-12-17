import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from 'react'

export type TutorialWireKind = 'number' | 'bool' | 'trigger'

export interface TutorialEdgeSpec {
  id: string
  from: { blockId: string; port: string }
  to: { blockId: string; port: string }
  kind: TutorialWireKind
  /** 数据 / 触发是否正在有效传递；false 时连线变暗且不显示流动脉冲。 */
  active?: boolean
  /** 人为淡化（例如上游冻结导致连线被阻断）。 */
  dim?: boolean
  /** 反馈回边：点划线样式，数据 / bool 环由引擎自动延迟一拍。 */
  feedback?: boolean
  hidden?: boolean
  hintParts?: string[]
}

export interface TutorialDraftEdge {
  blockId: string
  port: string
  clientX: number
  clientY: number
  kind: TutorialWireKind
}

interface TutorialMiniStageProps {
  edges: TutorialEdgeSpec[]
  children: ReactNode
  className?: string
  style?: CSSProperties
  draftEdge?: TutorialDraftEdge | null
}

interface Point {
  x: number
  y: number
}

interface StageGeometry {
  paths: Record<string, string>
  draftPath: string | null
}

function roundedStepPath(source: Point, target: Point): string {
  const { x: sx, y: sy } = source
  const { x: tx, y: ty } = target
  if (Math.abs(ty - sy) < 1) {
    return `M ${sx} ${sy} L ${tx} ${ty}`
  }
  if (tx > sx + 10) {
    const midX = sx + (tx - sx) / 2
    const sign = ty > sy ? 1 : -1
    const radius = Math.min(10, (tx - sx) / 2, Math.abs(ty - sy) / 2)
    return [
      `M ${sx} ${sy}`,
      `L ${midX - radius} ${sy}`,
      `Q ${midX} ${sy} ${midX} ${sy + sign * radius}`,
      `L ${midX} ${ty - sign * radius}`,
      `Q ${midX} ${ty} ${midX + radius} ${ty}`,
      `L ${tx} ${ty}`,
    ].join(' ')
  }
  const bend = Math.max(30, Math.abs(tx - sx) * 0.4)
  return `M ${sx} ${sy} C ${sx + bend} ${sy}, ${tx - bend} ${ty}, ${tx} ${ty}`
}

function feedbackLoopPath(source: Point, target: Point): string {
  const outX = source.x + 38
  const inX = Math.min(target.x - 42, outX - 24)
  const loopY = Math.max(source.y, target.y) + 74
  const radius = 10
  return [
    `M ${source.x} ${source.y}`,
    `H ${outX - radius}`,
    `Q ${outX} ${source.y} ${outX} ${source.y + radius}`,
    `V ${loopY - radius}`,
    `Q ${outX} ${loopY} ${outX - radius} ${loopY}`,
    `H ${inX + radius}`,
    `Q ${inX} ${loopY} ${inX} ${loopY - radius}`,
    `V ${target.y + radius}`,
    `Q ${inX} ${target.y} ${inX + radius} ${target.y}`,
    `H ${target.x}`,
  ].join(' ')
}

function draftPathTo(source: Point, target: Point): string {
  const bend = Math.max(24, Math.min(80, Math.abs(target.x - source.x) * 0.5))
  return `M ${source.x} ${source.y} C ${source.x + bend} ${source.y}, ${target.x - bend} ${target.y}, ${target.x} ${target.y}`
}

function handleCenter(
  stage: HTMLElement,
  blockId: string,
  port: string,
  side: 'input' | 'output',
): Point | null {
  const element = stage.querySelector<HTMLElement>(
    `[data-block-id="${blockId}"] [data-handle-port="${port}"][data-handle-side="${side}"]`,
  )
  if (!element) {
    return null
  }
  const stageRect = stage.getBoundingClientRect()
  const rect = element.getBoundingClientRect()
  return {
    x: rect.left + rect.width / 2 - stageRect.left,
    y: rect.top + rect.height / 2 - stageRect.top,
  }
}

function geometryMatches(previous: StageGeometry, next: StageGeometry): boolean {
  if (previous.draftPath !== next.draftPath) {
    return false
  }
  const previousKeys = Object.keys(previous.paths)
  const nextKeys = Object.keys(next.paths)
  if (previousKeys.length !== nextKeys.length) {
    return false
  }
  return nextKeys.every((key) => previous.paths[key] === next.paths[key])
}

/**
 * 教程迷你画布舞台：DOM 节点使用真实 `TutorialBlockCard` 外观，
 * 连线层依据真实端口手柄位置实时测量，颜色 / 箭头 / 脉冲样式与画布一致。
 */
export default function TutorialMiniStage({
  edges,
  children,
  className = '',
  style,
  draftEdge = null,
}: TutorialMiniStageProps) {
  const stageRef = useRef<HTMLDivElement>(null)
  const rawId = useId().replace(/[^a-zA-Z0-9_-]/g, '')
  const markerId = (kind: TutorialWireKind): string => `tv-wire-arrow-${rawId}-${kind}`
  const [geometry, setGeometry] = useState<StageGeometry>({ paths: {}, draftPath: null })

  useEffect(() => {
    const stage = stageRef.current
    if (!stage) {
      return
    }
    let frame = 0
    const measure = () => {
      window.cancelAnimationFrame(frame)
      frame = window.requestAnimationFrame(() => {
        const nextPaths: Record<string, string> = {}
        for (const edge of edges) {
          const source = handleCenter(stage, edge.from.blockId, edge.from.port, 'output')
          const target = handleCenter(stage, edge.to.blockId, edge.to.port, 'input')
          if (source && target) {
            nextPaths[edge.id] = edge.feedback
              ? feedbackLoopPath(source, target)
              : roundedStepPath(source, target)
          }
        }
        let nextDraftPath: string | null = null
        const draft = draftEdge
        if (draft) {
          const source = handleCenter(stage, draft.blockId, draft.port, 'output')
          const stageRect = stage.getBoundingClientRect()
          if (source) {
            nextDraftPath = draftPathTo(source, {
              x: draft.clientX - stageRect.left,
              y: draft.clientY - stageRect.top,
            })
          }
        }
        const next: StageGeometry = { paths: nextPaths, draftPath: nextDraftPath }
        setGeometry((previous) => (geometryMatches(previous, next) ? previous : next))
      })
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(stage)
    window.addEventListener('resize', measure)
    return () => {
      window.cancelAnimationFrame(frame)
      observer.disconnect()
      window.removeEventListener('resize', measure)
    }
  })

  const visibleEdges = edges.filter((edge) => !edge.hidden)

  return (
    <div ref={stageRef} className={`tv-stage${className ? ` ${className}` : ''}`} style={style}>
      <svg className="tv-stage-edges" aria-hidden="true">
        <defs>
          {(['number', 'bool', 'trigger'] as const).map((kind) => (
            <marker
              key={kind}
              id={markerId(kind)}
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M9 5 L2 1 L0 5 L2 9 Z" className={`tv-arrow is-${kind}`} />
            </marker>
          ))}
        </defs>
        {visibleEdges.map((edge) => {
          const path = geometry.paths[edge.id]
          if (!path) {
            return null
          }
          const live = edge.active !== false && !edge.dim
          return (
            <g
              key={edge.id}
              className={`tv-wire is-${edge.kind}${live ? '' : ' is-idle'}${
                edge.dim ? ' is-dim' : ''
              }${edge.feedback ? ' has-feedback' : ''}`}
              data-edge-id={edge.id}
              data-hint-parts={edge.hintParts?.join(' ')}
            >
              <path className="tv-wire-path" d={path} markerEnd={`url(#${markerId(edge.kind)})`} />
              {live && <path className="tv-wire-pulse" d={path} />}
            </g>
          )
        })}
        {draftEdge && geometry.draftPath && (
          <path
            className={`tv-wire-draft is-${draftEdge.kind}`}
            d={geometry.draftPath}
            markerEnd={`url(#${markerId(draftEdge.kind)})`}
          />
        )}
      </svg>
      {children}
    </div>
  )
}
