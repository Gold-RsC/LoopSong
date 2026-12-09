import { useEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent } from 'react'
import {
  assignComponentsToLibrary,
  COMPONENTS_CHANGED_EVENT,
  loadLocalComponents,
  parseComponentLibraryPackage,
  upsertLocalComponent,
} from '../components/library'
import { builtinComponents } from '../components/presets'
import { createId } from '../lib/id'
import type { ComponentDefinition } from '../schema/project'
import { readFileAsText } from '../store/persistence'
import { useEngineStore } from '../store/engineStore'
import { useProjectStore } from '../store/projectStore'
import { useUiStore } from '../store/uiStore'
import { usePlacementContext } from './placement'

interface ComponentGroup {
  id: string
  name: string
  components: ComponentDefinition[]
}

const COMPONENT_COLOR = '#ff9f6b'

function libraryKey(component: ComponentDefinition): string {
  if (component.libraryId) {
    return component.libraryId
  }
  return component.id.startsWith('builtin.') ? 'builtin' : 'project'
}

function libraryName(component: ComponentDefinition): string {
  if (component.libraryName) {
    return component.libraryName
  }
  return component.id.startsWith('builtin.') ? '内置组件' : '工程组件'
}

export default function ComponentLibrary({ hideHeader = false }: { hideHeader?: boolean }) {
  const [query, setQuery] = useState('')
  const [localComponents, setLocalComponents] = useState<ComponentDefinition[]>(() =>
    loadLocalComponents(),
  )
  const fileInputRef = useRef<HTMLInputElement>(null)
  const placementRef = usePlacementContext()
  const project = useProjectStore((state) => state.project)
  const editStack = useProjectStore((state) => state.editStack)
  const addComponentInstance = useProjectStore((state) => state.addComponentInstance)
  const running = useEngineStore((state) => state.status.running)
  const pushNotice = useUiStore((state) => state.pushNotice)
  const currentComponentId = editStack[editStack.length - 1]

  useEffect(() => {
    const refresh = () => setLocalComponents(loadLocalComponents())
    window.addEventListener(COMPONENTS_CHANGED_EVENT, refresh)
    return () => window.removeEventListener(COMPONENTS_CHANGED_EVENT, refresh)
  }, [])

  const groups = useMemo<ComponentGroup[]>(() => {
    const all = new Map<string, ComponentDefinition>()
    for (const component of builtinComponents) {
      all.set(component.id, component)
    }
    for (const component of localComponents) {
      all.set(component.id, component)
    }
    for (const component of project.components) {
      all.set(component.id, component)
    }

    const byLibrary = new Map<string, ComponentGroup>()
    for (const component of all.values()) {
      if (component.id === currentComponentId) {
        continue
      }
      const key = libraryKey(component)
      const name = libraryName(component)
      const group = byLibrary.get(key) ?? {
        id: key,
        name,
        components: [],
      }
      group.components.push(component)
      byLibrary.set(key, group)
    }

    const needle = query.trim().toLowerCase()
    return [...byLibrary.values()]
      .map((group) => ({
        ...group,
        components: group.components
          .filter(
            (component) =>
              !needle ||
              component.name.toLowerCase().includes(needle) ||
              component.description.toLowerCase().includes(needle),
          )
          .sort((left, right) => left.name.localeCompare(right.name, 'zh-CN')),
      }))
      .filter((group) => group.components.length > 0)
      .sort((left, right) => {
        if (left.id === 'builtin') return -1
        if (right.id === 'builtin') return 1
        return left.name.localeCompare(right.name, 'zh-CN')
      })
  }, [currentComponentId, localComponents, project.components, query])

  const count = groups.reduce((sum, group) => sum + group.components.length, 0)

  const handleAdd = (component: ComponentDefinition) => {
    if (running) {
      return
    }
    const center = placementRef?.current?.() ?? { x: 0, y: 0 }
    addComponentInstance(component.id, { x: center.x - 110, y: center.y - 70 }, component)
  }

  const handleDragStart = (event: DragEvent<HTMLButtonElement>, component: ComponentDefinition) => {
    event.dataTransfer.setData('application/x-sim-component', component.id)
    event.dataTransfer.effectAllowed = 'move'
  }

  const handleImport = async (file: File) => {
    try {
      const parsed = parseComponentLibraryPackage(await readFileAsText(file))
      const existingComponents = [
        ...builtinComponents,
        ...loadLocalComponents(),
        ...useProjectStore.getState().project.components,
      ]
      const existingIds = new Set(existingComponents.map((component) => component.id))
      const idMap = new Map<string, string>()
      for (const component of parsed.components) {
        if (existingIds.has(component.id)) {
          idMap.set(component.id, createId('comp'))
        }
      }
      const existingLibraryIds = new Set(
        loadLocalComponents()
          .map((component) => component.libraryId)
          .filter((id): id is string => Boolean(id)),
      )
      const libraryId =
        parsed.id && !existingLibraryIds.has(parsed.id) && parsed.id !== 'builtin'
          ? parsed.id
          : createId('lib')
      const components = assignComponentsToLibrary(
        parsed.components.map((component) => {
          const next = structuredClone(component)
          next.id = idMap.get(next.id) ?? next.id
          for (const block of next.blocks) {
            if (block.type === 'component' && typeof block.params.componentId === 'string') {
              block.params.componentId =
                idMap.get(block.params.componentId) ?? block.params.componentId
            }
          }
          return next
        }),
        libraryId,
        parsed.name,
      )
      for (const component of components) {
        upsertLocalComponent(component)
      }
      setLocalComponents(loadLocalComponents())
      pushNotice(`已导入组件库「${parsed.name}」（${components.length} 个组件）`, 'info')
    } catch (error) {
      pushNotice(error instanceof Error ? error.message : '导入组件库失败', 'error')
    }
  }

  return (
    <aside className="panel component-library" aria-label="组件库">
      {!hideHeader && (
        <header className="panel-header">
          <h2>组件库</h2>
          <span className="panel-count">{count}</span>
        </header>
      )}

      <label className="palette-search">
        <span className="sr-only">搜索组件</span>
        <input
          type="search"
          placeholder="搜索组件"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </label>

      <div className="component-library-import">
        <input
          ref={fileInputRef}
          data-testid="component-library-file-input"
          type="file"
          accept=".json,application/json"
          hidden
          onChange={(event) => {
            const file = event.target.files?.[0]
            event.target.value = ''
            if (file) {
              void handleImport(file)
            }
          }}
        />
        <button
          className="btn btn-small component-import-btn"
          type="button"
          onClick={() => fileInputRef.current?.click()}
        >
          导入组件库
        </button>
      </div>

      <div className="palette-body component-library-body">
        {groups.map((group) => (
          <section
            className="palette-category component-library-group"
            key={group.id}
            style={{ '--cat-color': COMPONENT_COLOR } as CSSProperties}
          >
            <header className="palette-category-header">
              <span className="cat-dot" aria-hidden="true" />
              <h3>{group.name}</h3>
              <span className="cat-count">{group.components.length}</span>
            </header>
            <ul className="palette-items">
              {group.components.map((component) => (
                <li key={component.id}>
                  <button
                    className="palette-item"
                    type="button"
                    draggable={!running}
                    disabled={running}
                    title={
                      running ? '运行中不可修改拓扑' : `${component.description}（拖拽或单击添加）`
                    }
                    onClick={() => handleAdd(component)}
                    onDragStart={(event) => handleDragStart(event, component)}
                  >
                    <span className="item-grip" aria-hidden="true" />
                    <span className="item-label">{component.name}</span>
                    <span className="item-type">组件</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
        {groups.length === 0 && <p className="palette-no-result">没有匹配的组件</p>}
      </div>

      <p className="palette-hint">
        {running ? '运行中：暂停后可放置组件' : '拖拽到画布，或单击放置到视口中央'}
      </p>
    </aside>
  )
}
