import { useState } from 'react'
import ComponentLibrary from './ComponentLibrary'
import Palette from './Palette'

type LibraryTab = 'blocks' | 'components'

export default function LibraryPanel() {
  const [tab, setTab] = useState<LibraryTab>('blocks')

  return (
    <div className="panel library-panel" role="region" aria-label="元件与组件库">
      <div className="library-tabs" role="tablist" aria-label="库切换">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'blocks'}
          className={`library-tab${tab === 'blocks' ? ' library-tab-active' : ''}`}
          onClick={() => setTab('blocks')}
        >
          元件库
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'components'}
          className={`library-tab${tab === 'components' ? ' library-tab-active' : ''}`}
          onClick={() => setTab('components')}
        >
          组件库
        </button>
      </div>
      {tab === 'blocks' ? <Palette hideHeader /> : <ComponentLibrary hideHeader />}
    </div>
  )
}
