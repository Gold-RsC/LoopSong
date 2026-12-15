import { useEffect, useRef, useState } from 'react'

interface LayoutResizerProps {
  orientation: 'vertical' | 'horizontal'
  ariaLabel: string
  value: number
  min: number
  max: number
  /** 指针移动方向的符号：向右/向下拖动时值变化的方向 */
  deltaSign: 1 | -1
  increaseKey: string
  decreaseKey: string
  onResize: (value: number) => void
  onReset?: () => void
  /** 拖拽原始尺寸不超过该值时触发折叠（例如面板被拖到远小于最小宽度）。 */
  collapseThreshold?: number
  onCollapse?: () => void
  /** 拖拽原始尺寸达到该值时触发全屏/展开（例如示波器向上拖过最大高度）。 */
  expandThreshold?: number
  onExpand?: () => void
}

export default function LayoutResizer({
  orientation,
  ariaLabel,
  value,
  min,
  max,
  deltaSign,
  increaseKey,
  decreaseKey,
  onResize,
  onReset,
  collapseThreshold,
  onCollapse,
  expandThreshold,
  onExpand,
}: LayoutResizerProps) {
  const dragRef = useRef<{
    pointerId: number
    startX: number
    startY: number
    startValue: number
    triggered: boolean
  } | null>(null)
  const [dragging, setDragging] = useState(false)

  useEffect(() => {
    if (!dragging) {
      return
    }
    const previousCursor = document.body.style.cursor
    const previousSelect = document.body.style.userSelect
    document.body.style.cursor = orientation === 'vertical' ? 'col-resize' : 'row-resize'
    document.body.style.userSelect = 'none'
    return () => {
      document.body.style.cursor = previousCursor
      document.body.style.userSelect = previousSelect
    }
  }, [dragging, orientation])

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    event.preventDefault()
    event.currentTarget.focus({ preventScroll: true })
    event.currentTarget.setPointerCapture(event.pointerId)
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      startValue: value,
      triggered: false,
    }
    setDragging(true)
  }

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId || drag.triggered) return
    const delta =
      orientation === 'vertical' ? event.clientX - drag.startX : event.clientY - drag.startY
    const rawValue = drag.startValue + delta * deltaSign

    const trigger = (callback: (() => void) | undefined) => {
      drag.triggered = true
      dragRef.current = null
      setDragging(false)
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId)
      }
      callback?.()
    }

    if (onCollapse && collapseThreshold !== undefined && rawValue <= collapseThreshold) {
      trigger(onCollapse)
      return
    }
    if (onExpand && expandThreshold !== undefined && rawValue >= expandThreshold) {
      trigger(onExpand)
      return
    }

    onResize(rawValue)
  }

  const finishDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    dragRef.current = null
    setDragging(false)
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
  }

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? 48 : 16
    if (event.key === increaseKey) {
      event.preventDefault()
      onResize(value + step)
    } else if (event.key === decreaseKey) {
      event.preventDefault()
      onResize(value - step)
    } else if (event.key === 'Home') {
      event.preventDefault()
      onResize(min)
    } else if (event.key === 'End') {
      event.preventDefault()
      onResize(max)
    } else if (event.key === 'Enter' && onReset) {
      event.preventDefault()
      onReset()
    }
  }

  return (
    <div
      className={`layout-resizer layout-resizer-${orientation}${dragging ? ' is-active' : ''}`}
      role="separator"
      aria-orientation={orientation}
      aria-label={ariaLabel}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={Math.round(value)}
      tabIndex={0}
      title="拖动调整大小；方向键微调；Enter 或双击恢复默认"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={finishDrag}
      onPointerCancel={finishDrag}
      onLostPointerCapture={() => {
        if (dragRef.current) {
          dragRef.current = null
          setDragging(false)
        }
      }}
      onDoubleClick={() => onReset?.()}
      onKeyDown={handleKeyDown}
    />
  )
}
