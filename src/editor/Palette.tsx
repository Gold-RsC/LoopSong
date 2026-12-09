import { useEffect, useMemo, useState, type CSSProperties, type DragEvent } from 'react'
import { COMPONENTS_CHANGED_EVENT, loadLocalComponents } from '../components/library'
import { builtinComponents } from '../components/presets'
import type { ComponentDefinition } from '../schema/project'
import { blockCategories, blockDefinitions } from '../blocks/catalog'
import { useEngineStore } from '../store/engineStore'
import { currentGraphOf, useProjectStore } from '../store/projectStore'

function getComponentColor(): string {
  return '#ff9f6b'
}

export default function Palette() {
  const [query, setQuery] = useState('')
  const [localComponents, setLocalComponents] = useState<ComponentDefinition[]>(() =>
    loadLocalComponents(),
  )

  useEffect(() => {
    const refresh = () => setLocalComponents(loadLocalComponents())
    window.addEventListener(COMPONENTS_CHANGED_EVENT, refresh)
    return () => window.removeEventListener(COMPONENTS_CHANGED_EVENT, refresh)
  }, [])
  const addBlock = useProjectStore((state) => state.addBlock)
  const addComponentInstance = useProjectStore((state) => state.addComponentInstance)
  const project = useProjectStore((state) => state.project)
  const editStack = useProjectStore((state) => state.editStack)
  const graph = useMemo(() => currentGraphOf(project, editStack), [editStack, project])
  const running = useEngineStore((state) => state.status.running)
  const currentComponentId = editStack[editStack.length - 1]

  const componentItems = useMemo(() => {
    const byId = new Map<string, ComponentDefinition>()
    for (const component of builtinComponents) {
      byId.set(component.id, component)
    }
    for (const component of localComponents) {
      byId.set(component.id, component)
    }
    for (const component of project.components) {
      byId.set(component.id, component)
    }
    const needle = query.trim().toLowerCase()
    return [...byId.values()]
      .filter((component) => component.id !== currentComponentId)
      .filter(
        (component) =>
          !needle ||
          component.name.toLowerCase().includes(needle) ||
          component.description.toLowerCase().includes(needle),
      )
      .sort((left, right) => left.name.localeCompare(right.name, 'zh-CN'))
  }, [currentComponentId, localComponents, project.components, query])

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

  const count = groups.reduce((sum, group) => sum + group.items.length, 0) + componentItems.length

  const handleClick = (type: string) => {
    if (running) {
      return
    }
    const index = graph.blocks.length
    addBlock(type, {
      x: 140 + (index % 6) * 220,
      y: 100 + Math.floor(index / 6) * 150,
    })
  }

  const handleComponentClick = (component: ComponentDefinition) => {
    if (running) {
      return
    }
    const index = graph.blocks.length
    addComponentInstance(
      component.id,
      {
        x: 180 + (index % 5) * 240,
        y: 120 + Math.floor(index / 5) * 160,
      },
      component,
    )
  }

  const handleDragStart = (event: DragEvent<HTMLButtonElement>, type: string) => {
    event.dataTransfer.setData('application/x-sim-block', type)
    event.dataTransfer.effectAllowed = 'move'
  }

  return (
    <aside className="panel palette" aria-label="元件库">
      <header className="panel-header">
        <h2>元件库</h2>
        <span className="panel-count">{count}</span>
      </header>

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
        {componentItems.length > 0 && (
          <section
            className="palette-category"
            style={{ '--cat-color': getComponentColor() } as CSSProperties}
          >
            <header className="palette-category-header">
              <span className="cat-dot" aria-hidden="true" />
              <h3>组件</h3>
              <span className="cat-count">{componentItems.length}</span>
            </header>
            <ul className="palette-items">
              {componentItems.map((component) => (
                <li key={component.id}>
                  <button
                    className="palette-item"
                    type="button"
                    disabled={running}
                    title={running ? '运行中不可修改拓扑' : `${component.description}（单击添加）`}
                    onClick={() => handleComponentClick(component)}
                  >
                    <span className="item-grip" aria-hidden="true" />
                    <span className="item-label">{component.name}</span>
                    <span className="item-type">组件</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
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
        {groups.length === 0 && componentItems.length === 0 && (
          <p className="palette-no-result">没有匹配的元件</p>
        )}
      </div>

      <p className="palette-hint">
        {running ? '运行中：暂停后可编辑拓扑' : '拖拽到画布，或单击快速添加'}
      </p>
    </aside>
  )
}
