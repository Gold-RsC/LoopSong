import { useMemo, useState, type CSSProperties, type DragEvent } from 'react'
import { blockCategories, blockDefinitions } from '../blocks/catalog'
import { useEngineStore } from '../store/engineStore'
import { useProjectStore } from '../store/projectStore'
import { usePlacementContext } from './placement'

export default function Palette({ hideHeader = false }: { hideHeader?: boolean }) {
  const [query, setQuery] = useState('')
  const addBlock = useProjectStore((state) => state.addBlock)
  const running = useEngineStore((state) => state.status.running)
  const placementRef = usePlacementContext()

  const groups = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return blockCategories
      .map((category) => ({
        ...category,
        items: blockDefinitions.filter((definition) => {
          if (definition.hidden || definition.category !== category.id) {
            return false
          }
          if (!needle) {
            return true
          }
          return (
            definition.label.toLowerCase().includes(needle) ||
            definition.type.toLowerCase().includes(needle) ||
            definition.description.toLowerCase().includes(needle)
          )
        }),
      }))
      .filter((category) => category.items.length > 0)
  }, [query])

  const count = groups.reduce((sum, group) => sum + group.items.length, 0)

  const handleClick = (type: string) => {
    if (running) {
      return
    }
    const center = placementRef?.current?.() ?? { x: 0, y: 0 }
    addBlock(type, { x: center.x - 100, y: center.y - 65 })
  }

  const handleDragStart = (event: DragEvent<HTMLButtonElement>, type: string) => {
    event.dataTransfer.setData('application/x-sim-block', type)
    event.dataTransfer.effectAllowed = 'move'
  }

  return (
    <aside className="panel palette" aria-label="元件库">
      {!hideHeader && (
        <header className="panel-header">
          <h2>元件库</h2>
          <span className="panel-count">{count}</span>
        </header>
      )}

      <label className="palette-search">
        <span className="sr-only">搜索元件</span>
        <input
          type="search"
          placeholder="搜索元件"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </label>

      <div className="palette-body">
        {groups.map((category) => (
          <section
            className="palette-category"
            key={category.id}
            style={{ '--cat-color': category.color } as CSSProperties}
          >
            <header className="palette-category-header">
              <span className="cat-dot" aria-hidden="true" />
              <h3>{category.label}</h3>
              <span className="cat-count">{category.items.length}</span>
            </header>
            <ul className="palette-items">
              {category.items.map((item) => (
                <li key={item.type}>
                  <button
                    className="palette-item"
                    type="button"
                    draggable={!running}
                    disabled={running}
                    title={running ? '运行中不可修改拓扑' : `${item.description}（拖拽或单击添加）`}
                    onClick={() => handleClick(item.type)}
                    onDragStart={(event) => handleDragStart(event, item.type)}
                  >
                    <span className="item-grip" aria-hidden="true" />
                    <span className="item-label">{item.label}</span>
                    <span className="item-type">{item.type}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
        {groups.length === 0 && <p className="palette-no-result">没有匹配的元件</p>}
      </div>

      <p className="palette-hint">
        {running ? '运行中：暂停后可编辑拓扑' : '拖拽到画布，或单击放置到视口中央'}
      </p>
    </aside>
  )
}
