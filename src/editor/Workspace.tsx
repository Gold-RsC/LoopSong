import { useRef } from 'react'
import {
  INSPECTOR_MAX_WIDTH,
  INSPECTOR_MIN_WIDTH,
  LIBRARY_MAX_WIDTH,
  LIBRARY_MIN_WIDTH,
  LAYOUT_DRAG_OVERSCROLL,
  useLayoutStore,
} from '../store/layoutStore'
import Canvas from './Canvas'
import Inspector from './Inspector'
import LayoutResizer from './LayoutResizer'
import LibraryPanel from './LibraryPanel'
import { PlacementContext, type PlacementCenter } from './placement'

interface WorkspaceProps {
  className?: string
}

interface CollapsedRailProps {
  side: 'left' | 'right'
  label: string
  ariaLabel: string
  onExpand: () => void
}

function CollapsedRail({ side, label, ariaLabel, onExpand }: CollapsedRailProps) {
  return (
    <div className={`workspace-rail workspace-rail-${side}`}>
      <button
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

export default function Workspace({ className = '' }: WorkspaceProps) {
  const placementRef = useRef<PlacementCenter | null>(null)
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
        className={`workspace${className ? ` ${className}` : ''}`}
        style={{ gridTemplateColumns }}
      >
        {libraryCollapsed ? (
          <CollapsedRail
            side="left"
            label="元件库"
            ariaLabel="展开库面板"
            onExpand={() => setLibraryCollapsed(false)}
          />
        ) : (
          <LibraryPanel onCollapse={() => setLibraryCollapsed(true)} />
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
        <Canvas />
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
            onExpand={() => setInspectorCollapsed(false)}
          />
        ) : (
          <Inspector onCollapse={() => setInspectorCollapsed(true)} />
        )}
      </div>
    </PlacementContext.Provider>
  )
}
