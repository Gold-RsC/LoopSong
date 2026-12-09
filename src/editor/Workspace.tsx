import { useRef } from 'react'
import Canvas from './Canvas'
import Inspector from './Inspector'
import LibraryPanel from './LibraryPanel'
import { PlacementContext, type PlacementCenter } from './placement'

interface WorkspaceProps {
  className?: string
}

export default function Workspace({ className = '' }: WorkspaceProps) {
  const placementRef = useRef<PlacementCenter | null>(null)

  return (
    <PlacementContext.Provider value={placementRef}>
      <div className={`workspace${className ? ` ${className}` : ''}`}>
        <LibraryPanel />
        <Canvas />
        <Inspector />
      </div>
    </PlacementContext.Provider>
  )
}
