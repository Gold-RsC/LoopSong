import { useRef } from 'react'
import Canvas from './Canvas'
import ComponentLibrary from './ComponentLibrary'
import Inspector from './Inspector'
import Palette from './Palette'
import { PlacementContext, type PlacementCenter } from './placement'

interface WorkspaceProps {
  className?: string
}

export default function Workspace({ className = '' }: WorkspaceProps) {
  const placementRef = useRef<PlacementCenter | null>(null)

  return (
    <PlacementContext.Provider value={placementRef}>
      <div className={`workspace${className ? ` ${className}` : ''}`}>
        <div className="side-panels">
          <Palette />
          <ComponentLibrary />
        </div>
        <Canvas />
        <Inspector />
      </div>
    </PlacementContext.Provider>
  )
}
