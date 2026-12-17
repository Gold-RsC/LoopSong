import { useViewStore } from '../store/viewStore'
import ComponentLibrary from './ComponentLibrary'
import FunctionLibrary from './FunctionLibrary'
import Palette from './Palette'

interface LibraryPanelProps {
  onCollapse?: () => void
}

export default function LibraryPanel({ onCollapse }: LibraryPanelProps) {
  const tab = useViewStore((state) => state.libraryTab)
  const setTab = useViewStore((state) => state.setLibraryTab)

  return (
    <div className="panel library-panel" role="region" aria-label="元件、组件与函数库">
      <div className="library-header-row">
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
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'functions'}
            className={`library-tab${tab === 'functions' ? ' library-tab-active' : ''}`}
            onClick={() => setTab('functions')}
          >
            函数库
          </button>
        </div>
        {onCollapse && (
          <button
            type="button"
            className="panel-collapse-btn"
            aria-label="折叠库面板"
            title="折叠库面板"
            onClick={onCollapse}
          >
            <span aria-hidden="true">«</span>
          </button>
        )}
      </div>
      {tab === 'blocks' && <Palette hideHeader />}
      {tab === 'components' && <ComponentLibrary hideHeader />}
      {tab === 'functions' && <FunctionLibrary hideHeader />}
    </div>
  )
}
