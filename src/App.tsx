import { useState } from 'react'
import AboutDialog from './editor/AboutDialog'
import Canvas from './editor/Canvas'
import Inspector from './editor/Inspector'
import Palette from './editor/Palette'
import Toolbar from './editor/Toolbar'
import ScopePanel from './scope/ScopePanel'

export default function App() {
  const [aboutOpen, setAboutOpen] = useState(false)

  return (
    <div className="app">
      <Toolbar onOpenAbout={() => setAboutOpen(true)} />
      <main className="workspace">
        <Palette />
        <Canvas />
        <Inspector />
      </main>
      <ScopePanel />
      <AboutDialog open={aboutOpen} onClose={() => setAboutOpen(false)} />
    </div>
  )
}
