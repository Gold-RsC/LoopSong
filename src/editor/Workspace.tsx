import { useEffect, useRef } from 'react'
import {
  INSPECTOR_MAX_WIDTH,
  INSPECTOR_MIN_WIDTH,
  LIBRARY_MAX_WIDTH,
  LIBRARY_MIN_WIDTH,
  LAYOUT_DRAG_OVERSCROLL,
  useLayoutStore,
} from '../store/layoutStore'
import Canvas, { type CanvasEmptyActions } from './Canvas'
import Inspector from './Inspector'
import LayoutResizer from './LayoutResizer'
import LibraryPanel from './LibraryPanel'
import { PlacementContext, type PlacementCenter } from './placement'

interface WorkspaceProps {
  className?: string
  emptyActions?: CanvasEmptyActions
}

interface CollapsedRailProps {
  side: 'left' | 'right'
  label: string
  ariaLabel: string
  buttonRef?: React.RefObject<HTMLButtonElement>
  onExpand: () => void
}

function CollapsedRail({ side, label, ariaLabel, buttonRef, onExpand }: CollapsedRailProps) {
  return (
    <div className={`workspace-rail workspace-rail-${side}`}>
      <button
        ref={buttonRef}
        type="button"
        className="workspace-rail-button"
        aria-label={ariaLabel}
        title={ariaLabel}
        onClick={onExpand}
      >
        <span className="workspace-rail-arrow" aria-hidden="true">
          {side === 'left' ? '»' : '«'}
        </span>
        <span className="workspace-rail-label">{label}</span>
      </button>
    </div>
  )
}

export default function Workspace({ className = '', emptyActions }: WorkspaceProps) {
  const placementRef = useRef<PlacementCenter | null>(null)
  const workspaceRef = useRef<HTMLDivElement>(null)
  const libraryRailRef = useRef<HTMLButtonElement>(null)
  const inspectorRailRef = useRef<HTMLButtonElement>(null)
  const pendingLibraryFocusRef = useRef<'collapsed' | 'expanded' | null>(null)
  const pendingInspectorFocusRef = useRef<'collapsed' | 'expanded' | null>(null)
  const libraryWidth = useLayoutStore((state) => state.libraryWidth)
  const inspectorWidth = useLayoutStore((state) => state.inspectorWidth)
  const libraryCollapsed = useLayoutStore((state) => state.libraryCollapsed)
  const inspectorCollapsed = useLayoutStore((state) => state.inspectorCollapsed)
  const setLibraryWidth = useLayoutStore((state) => state.setLibraryWidth)
  const setInspectorWidth = useLayoutStore((state) => state.setInspectorWidth)
  const setLibraryCollapsed = useLayoutStore((state) => state.setLibraryCollapsed)
  const setInspectorCollapsed = useLayoutStore((state) => state.setInspectorCollapsed)
  const resetLibraryWidth = useLayoutStore((state) => state.resetLibraryWidth)
  const resetInspectorWidth = useLayoutStore((state) => state.resetInspectorWidth)

  useEffect(() => {
    const pending = pendingLibraryFocusRef.current
    if (!pending) return
    pendingLibraryFocusRef.current = null
    if (pending === 'collapsed') {
      libraryRailRef.current?.focus()
    } else {
      workspaceRef.current
        ?.querySelector<HTMLElement>('.library-panel [role="tab"][aria-selected="true"]')
        ?.focus()
    }
  }, [libraryCollapsed])

  useEffect(() => {
    const pending = pendingInspectorFocusRef.current
    if (!pending) return
    pendingInspectorFocusRef.current = null
    if (pending === 'collapsed') {
      inspectorRailRef.current?.focus()
    } else {
      workspaceRef.current?.querySelector<HTMLElement>('.inspector .panel-collapse-btn')?.focus()
    }
  }, [inspectorCollapsed])

  const collapseLibrary = () => {
    pendingLibraryFocusRef.current = 'collapsed'
    setLibraryCollapsed(true)
  }

  const expandLibrary = () => {
    pendingLibraryFocusRef.current = 'expanded'
    setLibraryCollapsed(false)
  }

  const collapseInspector = () => {
    pendingInspectorFocusRef.current = 'collapsed'
    setInspectorCollapsed(true)
  }

  const expandInspector = () => {
    pendingInspectorFocusRef.current = 'expanded'
    setInspectorCollapsed(false)
  }

  const gridTemplateColumns = [
    libraryCollapsed ? '34px' : `${libraryWidth}px`,
    libraryCollapsed ? '0px' : '6px',
    'minmax(0, 1fr)',
    inspectorCollapsed ? '0px' : '6px',
    inspectorCollapsed ? '34px' : `${inspectorWidth}px`,
  ].join(' ')

  return (
    <PlacementContext.Provider value={placementRef}>
      <div
        ref={workspaceRef}
        className={`workspace${className ? ` ${className}` : ''}`}
        style={{ gridTemplateColumns }}
      >
        {libraryCollapsed ? (
          <CollapsedRail
            side="left"
            label="元件库"
            ariaLabel="展开库面板"
            buttonRef={libraryRailRef}
            onExpand={expandLibrary}
          />
        ) : (
          <LibraryPanel onCollapse={collapseLibrary} />
        )}
        {libraryCollapsed ? (
          <div className="layout-resizer-placeholder" aria-hidden="true" />
        ) : (
          <LayoutResizer
            orientation="vertical"
            ariaLabel="调整库面板宽度"
            value={libraryWidth}
            min={LIBRARY_MIN_WIDTH}
            max={LIBRARY_MAX_WIDTH}
            deltaSign={1}
            increaseKey="ArrowRight"
            decreaseKey="ArrowLeft"
            onResize={setLibraryWidth}
            onReset={resetLibraryWidth}
            collapseThreshold={LIBRARY_MIN_WIDTH - LAYOUT_DRAG_OVERSCROLL}
            onCollapse={() => setLibraryCollapsed(true)}
          />
        )}
        <Canvas emptyActions={emptyActions} />
        {inspectorCollapsed ? (
          <div className="layout-resizer-placeholder" aria-hidden="true" />
        ) : (
          <LayoutResizer
            orientation="vertical"
            ariaLabel="调整属性面板宽度"
            value={inspectorWidth}
            min={INSPECTOR_MIN_WIDTH}
            max={INSPECTOR_MAX_WIDTH}
            deltaSign={-1}
            increaseKey="ArrowLeft"
            decreaseKey="ArrowRight"
            onResize={setInspectorWidth}
            onReset={resetInspectorWidth}
            collapseThreshold={INSPECTOR_MIN_WIDTH - LAYOUT_DRAG_OVERSCROLL}
            onCollapse={() => setInspectorCollapsed(true)}
          />
        )}
        {inspectorCollapsed ? (
          <CollapsedRail
            side="right"
            label="属性"
            ariaLabel="展开属性面板"
            buttonRef={inspectorRailRef}
            onExpand={expandInspector}
          />
        ) : (
          <Inspector onCollapse={collapseInspector} />
        )}
      </div>
    </PlacementContext.Provider>
  )
}
