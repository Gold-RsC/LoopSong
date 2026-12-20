import { useEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent } from 'react'
import {
  assignComponentsToLibrary,
  COMPONENTS_CHANGED_EVENT,
  loadLocalComponents,
  parseComponentLibraryPackage,
  removeLocalComponent,
  removeLocalLibrary,
  upsertLocalComponent,
} from '../components/library'
import { builtinComponents } from '../components/presets'
import { createId, toSnakeCaseId, uniqueSemanticId } from '../lib/id'
import type { ComponentDefinition } from '../schema/project'
import { readFileAsText } from '../store/persistence'
import { useEngineStore } from '../store/engineStore'
import { useProjectStore } from '../store/projectStore'
import { useUiStore } from '../store/uiStore'
import { useViewStore } from '../store/viewStore'
import { LIBRARY_SOURCE_SECTIONS, mergeLibrarySource, type LibrarySource } from './librarySources'
import { usePlacementContext } from './placement'

interface ComponentGroup {
  id: string
  name: string
  source: LibrarySource
  components: ComponentDefinition[]
}

const COMPONENT_COLOR = '#ff9f6b'

function isBuiltinLibraryGroup(groupId: string): boolean {
  return groupId === 'builtin' || groupId.startsWith('diansai-')
}

function groupExpansionKey(groupId: string): string {
  return `component:${groupId}`
}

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
  const createEmptyComponent = useProjectStore((state) => state.createEmptyComponent)
  const removeComponentDefinition = useProjectStore((state) => state.removeComponentDefinition)
  const running = useEngineStore((state) => state.status.running)
  const pushNotice = useUiStore((state) => state.pushNotice)
  const libraryGroupExpanded = useViewStore((state) => state.libraryGroupExpanded)
  const setLibraryGroupExpanded = useViewStore((state) => state.setLibraryGroupExpanded)
  const currentComponentId = editStack[editStack.length - 1]

  useEffect(() => {
    const refresh = () => setLocalComponents(loadLocalComponents())
    window.addEventListener(COMPONENTS_CHANGED_EVENT, refresh)
    return () => window.removeEventListener(COMPONENTS_CHANGED_EVENT, refresh)
  }, [])

  const groups = useMemo<ComponentGroup[]>(() => {
    const entries = new Map<string, { component: ComponentDefinition; source: LibrarySource }>()
    const builtinById = new Map(builtinComponents.map((component) => [component.id, component]))
    const isBuiltinId = (id: string): boolean => builtinById.has(id) || id.startsWith('builtin.')
    const withBuiltinLibrary = (component: ComponentDefinition): ComponentDefinition => {
      const builtin = builtinById.get(component.id)
      return builtin
        ? {
            ...component,
            libraryId: builtin.libraryId,
            libraryName: builtin.libraryName,
          }
        : component
    }
    for (const component of builtinComponents) {
      entries.set(component.id, { component, source: 'builtin' })
    }
    for (const component of localComponents) {
      entries.set(component.id, {
        component: withBuiltinLibrary(component),
        source: isBuiltinId(component.id) ? 'builtin' : 'local',
      })
    }
    for (const component of project.components) {
      entries.set(component.id, {
        component: withBuiltinLibrary(component),
        source: isBuiltinId(component.id) ? 'builtin' : 'project',
      })
    }

    const byLibrary = new Map<string, ComponentGroup>()
    for (const { component, source } of entries.values()) {
      if (component.id === currentComponentId || component.id.startsWith('__inline.')) {
        continue
      }
      const key = libraryKey(component)
      if (key === 'builtin') {
        // 旧的内置对象预设仅供示例/旧工程使用，不在组件库中展示。
        continue
      }
      const name = libraryName(component)
      const existing = byLibrary.get(key)
      const group: ComponentGroup = existing ?? {
        id: key,
        name,
        source: isBuiltinLibraryGroup(key) ? 'builtin' : source,
        components: [],
      }
      if (!isBuiltinLibraryGroup(key)) {
        group.source = mergeLibrarySource(group.source, source)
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
        const order = [
          'diansai-base',
          'diansai-filter',
          'diansai-measure',
          'diansai-power',
          'diansai-control',
        ]
        const leftIndex = order.indexOf(left.id)
        const rightIndex = order.indexOf(right.id)
        const leftRank = leftIndex >= 0 ? leftIndex : order.length
        const rightRank = rightIndex >= 0 ? rightIndex : order.length
        if (leftRank !== rightRank) {
          return leftRank - rightRank
        }
        return left.name.localeCompare(right.name, 'zh-CN')
      })
  }, [currentComponentId, localComponents, project.components, query])

  const count = groups.reduce((sum, group) => sum + group.components.length, 0)
  const localIds = useMemo(
    () => new Set(localComponents.map((component) => component.id)),
    [localComponents],
  )

  const isReferenced = (componentId: string): boolean => {
    const state = useProjectStore.getState()
    const all = [...builtinComponents, ...loadLocalComponents(), ...state.project.components]
    return all.some(
      (component) =>
        component.id !== componentId &&
        component.blocks.some(
          (block) => block.type === 'component' && block.params.componentId === componentId,
        ),
    )
  }

  const handleDeleteComponent = (component: ComponentDefinition) => {
    if (running) {
      pushNotice('运行中不可删除组件，请先暂停', 'warning')
      return
    }
    if (component.id.startsWith('builtin.')) {
      pushNotice('内置组件不可删除', 'warning')
      return
    }
    if (isReferenced(component.id)) {
      pushNotice(`组件「${component.name}」正被其他组件引用，请先删除依赖它的组件`, 'warning')
      return
    }
    if (
      !window.confirm(
        `删除组件「${component.name}」？
本地组件库中的副本会被移除；当前工程未使用的定义也会删除。`,
      )
    ) {
      return
    }
    if (localIds.has(component.id)) {
      removeLocalComponent(component.id)
    }
    const result = removeComponentDefinition(component.id)
    setLocalComponents(loadLocalComponents())
    if (result.reason === 'used') {
      pushNotice(`已从本地库移除「${component.name}」，当前工程仍在使用，工程内保留副本`, 'info')
    } else {
      pushNotice(`已删除组件「${component.name}」`, 'info')
    }
  }

  const handleDeleteLibrary = (group: ComponentGroup) => {
    if (running) {
      pushNotice('运行中不可删除组件库，请先暂停', 'warning')
      return
    }
    if (group.id === 'builtin' || group.id.startsWith('diansai-')) {
      pushNotice('内置组件库不可删除', 'warning')
      return
    }
    const libraryComponents = localComponents.filter(
      (component) => (component.libraryId ?? 'local') === group.id,
    )
    if (libraryComponents.length === 0) {
      pushNotice('该分组没有可删除的本地组件', 'warning')
      return
    }
    const ids = new Set(libraryComponents.map((component) => component.id))
    const referencedByOutside = localComponents.some(
      (component) =>
        !ids.has(component.id) &&
        component.blocks.some(
          (block) => block.type === 'component' && ids.has(String(block.params.componentId)),
        ),
    )
    if (referencedByOutside) {
      pushNotice('该库中的组件被其他库的组件引用，请先删除依赖它的组件', 'warning')
      return
    }
    if (
      !window.confirm(
        `删除组件库「${group.name}」及其 ${libraryComponents.length} 个本地组件？
当前工程正在使用的组件会保留工程副本。`,
      )
    ) {
      return
    }
    removeLocalLibrary(group.id)
    let kept = 0
    for (const component of libraryComponents) {
      const result = removeComponentDefinition(component.id)
      if (result.reason === 'used') {
        kept += 1
      }
    }
    setLocalComponents(loadLocalComponents())
    pushNotice(
      kept > 0
        ? `已删除组件库「${group.name}」的 ${libraryComponents.length} 个本地组件，${kept} 个使用中的组件保留在工程内`
        : `已删除组件库「${group.name}」（${libraryComponents.length} 个本地组件）`,
      'info',
    )
  }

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

  const handleCreateEmpty = () => {
    if (running) {
      return
    }
    const center = placementRef?.current?.() ?? { x: 0, y: 0 }
    createEmptyComponent({ x: center.x - 110, y: center.y - 70 })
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
          const generated = uniqueSemanticId(
            toSnakeCaseId(component.id.replace(/^builtin\./, '')) || 'component',
            existingIds,
            'component',
          )
          existingIds.add(generated)
          idMap.set(component.id, generated)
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
      setLibraryGroupExpanded(groupExpansionKey(libraryId), true)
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
        <button
          className="btn btn-small btn-primary component-import-btn"
          type="button"
          disabled={running}
          onClick={handleCreateEmpty}
        >
          + 新建空白组件
        </button>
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
        {LIBRARY_SOURCE_SECTIONS.map((section) => {
          const sectionGroups = groups.filter((group) => group.source === section.source)
          if (sectionGroups.length === 0) {
            return null
          }
          return (
            <section
              className="library-source-section"
              key={section.source}
              data-library-source={section.source}
              aria-label={section.label}
            >
              <header className="library-source-heading" title={section.hint}>
                <span className="library-source-label">{section.label}</span>
                <span className="library-source-rule" aria-hidden="true" />
              </header>
              {sectionGroups.map((group) => {
                const key = groupExpansionKey(group.id)
                const expanded =
                  query.trim() !== '' || (libraryGroupExpanded[key] ?? group.source !== 'builtin')
                const bodyId = `component-group-${group.id.replace(/[^a-zA-Z0-9_-]/g, '_')}`
                return (
                  <section
                    className={`palette-category component-library-group${expanded ? '' : ' is-collapsed'}`}
                    key={group.id}
                    style={{ '--cat-color': COMPONENT_COLOR } as CSSProperties}
                  >
                    <header className="palette-category-header">
                      <h3 className="library-group-heading">
                        <button
                          type="button"
                          className="library-group-toggle"
                          aria-expanded={expanded}
                          aria-controls={bodyId}
                          title={expanded ? `收起 ${group.name}` : `展开 ${group.name}`}
                          onClick={() => setLibraryGroupExpanded(key, !expanded)}
                        >
                          <svg
                            className={`library-group-chevron${expanded ? ' is-open' : ''}`}
                            viewBox="0 0 16 16"
                            aria-hidden="true"
                            focusable="false"
                          >
                            <path
                              d="M5.75 3.5 10.25 8l-4.5 4.5"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="1.6"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                          </svg>
                          <span className="cat-dot" aria-hidden="true" />
                          <span className="library-group-title">{group.name}</span>
                        </button>
                      </h3>
                      <span className="cat-count">{group.components.length}</span>
                      {group.id !== 'builtin' &&
                        !group.id.startsWith('diansai-') &&
                        localComponents.some(
                          (component) => (component.libraryId ?? 'local') === group.id,
                        ) && (
                          <button
                            className="component-delete-btn"
                            type="button"
                            disabled={running}
                            aria-label={`删除组件库 ${group.name}`}
                            title="删除组件库"
                            onClick={() => handleDeleteLibrary(group)}
                          >
                            ×
                          </button>
                        )}
                    </header>
                    {expanded && (
                      <div className="library-group-body" id={bodyId}>
                        <ul className="palette-items">
                          {group.components.map((component) => (
                            <li className="component-item-row" key={component.id}>
                              <button
                                className="palette-item"
                                type="button"
                                draggable={!running}
                                disabled={running}
                                title={
                                  running
                                    ? '运行中不可修改拓扑'
                                    : `${component.description}（拖拽或单击添加）`
                                }
                                onClick={() => handleAdd(component)}
                                onDragStart={(event) => handleDragStart(event, component)}
                              >
                                <span className="item-grip" aria-hidden="true" />
                                <span className="item-label">{component.name}</span>
                                <span className="item-type">组件</span>
                              </button>
                              {!component.id.startsWith('builtin.') && (
                                <button
                                  className="component-delete-btn"
                                  type="button"
                                  disabled={running}
                                  aria-label={`删除组件 ${component.name}`}
                                  title="删除组件"
                                  onClick={() => handleDeleteComponent(component)}
                                >
                                  ×
                                </button>
                              )}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </section>
                )
              })}
            </section>
          )
        })}
        {groups.length === 0 && <p className="palette-no-result">没有匹配的组件</p>}
      </div>
    </aside>
  )
}
