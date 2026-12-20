import { useEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent } from 'react'
import { FUNCTION_COLOR } from '../functions/definitions'
import { builtinFunctionModules } from '../functions/builtinModules'
import { moduleGetter } from '../functions/functionCall'
import {
  createEmptyFunctionModule,
  createFunctionModuleFromSource,
  FUNCTION_MODULES_CHANGED_EVENT,
  loadLocalFunctionModules,
  parseFunctionModulePackage,
  removeLocalFunctionModule,
  removeLocalFunctionModuleLibrary,
  upsertLocalFunctionModule,
} from '../functions/moduleLibrary'
import type { FunctionModuleDefinition } from '../schema/project'
import { createId, toSnakeCaseId, uniqueSemanticId } from '../lib/id'
import { readFileAsText, sanitizeFileName, saveTextFile } from '../store/persistence'
import { useEngineStore } from '../store/engineStore'
import { useProjectStore } from '../store/projectStore'
import { useUiStore } from '../store/uiStore'
import { useViewStore } from '../store/viewStore'
import { LIBRARY_SOURCE_SECTIONS, mergeLibrarySource, type LibrarySource } from './librarySources'
import { usePlacementContext } from './placement'
import FunctionModuleDialog from './FunctionModuleDialog'

interface FunctionLibraryGroup {
  id: string
  name: string
  source: LibrarySource
  modules: FunctionModuleDefinition[]
}

function isJsSourceFile(name: string): boolean {
  return /\.(?:js|mjs|cjs)$/i.test(name)
}

function isBuiltinModule(module: FunctionModuleDefinition): boolean {
  return module.id.startsWith('builtin.')
}

function isBuiltinLibraryGroup(groupId: string): boolean {
  return groupId.startsWith('builtin')
}

function groupExpansionKey(groupId: string): string {
  return `function:${groupId}`
}

export default function FunctionLibrary({ hideHeader = false }: { hideHeader?: boolean }) {
  const [query, setQuery] = useState('')
  const [localModules, setLocalModules] = useState<FunctionModuleDefinition[]>(() =>
    loadLocalFunctionModules(),
  )
  const [dialogInitial, setDialogInitial] = useState<FunctionModuleDefinition | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const placementRef = usePlacementContext()
  const project = useProjectStore((state) => state.project)
  const addFunctionCallInstance = useProjectStore((state) => state.addFunctionCallInstance)
  const running = useEngineStore((state) => state.status.running)
  const pushNotice = useUiStore((state) => state.pushNotice)
  const libraryGroupExpanded = useViewStore((state) => state.libraryGroupExpanded)
  const setLibraryGroupExpanded = useViewStore((state) => state.setLibraryGroupExpanded)

  useEffect(() => {
    const refresh = () => setLocalModules(loadLocalFunctionModules())
    window.addEventListener(FUNCTION_MODULES_CHANGED_EVENT, refresh)
    return () => window.removeEventListener(FUNCTION_MODULES_CHANGED_EVENT, refresh)
  }, [])

  const moduleEntries = useMemo<
    Array<{ module: FunctionModuleDefinition; source: LibrarySource }>
  >(() => {
    const entries = new Map<string, { module: FunctionModuleDefinition; source: LibrarySource }>()
    for (const module of builtinFunctionModules) {
      entries.set(module.id, { module, source: 'builtin' })
    }
    for (const module of localModules) {
      if (isBuiltinModule(module)) {
        continue
      }
      entries.set(module.id, { module, source: 'local' })
    }
    for (const module of project.functionModules ?? []) {
      if (
        isBuiltinModule(module) ||
        builtinFunctionModules.some((entry) => entry.id === module.id)
      ) {
        continue
      }
      entries.set(module.id, { module, source: 'project' })
    }
    return [...entries.values()]
  }, [localModules, project.functionModules])

  const moduleSources = useMemo(
    () => new Map(moduleEntries.map((entry) => [entry.module.id, entry.source])),
    [moduleEntries],
  )
  const localModuleIds = useMemo(
    () => new Set(localModules.filter((entry) => !isBuiltinModule(entry)).map((entry) => entry.id)),
    [localModules],
  )

  const groups = useMemo<FunctionLibraryGroup[]>(() => {
    const needle = query.trim().toLowerCase()
    const byLibrary = new Map<string, FunctionLibraryGroup>()
    for (const entry of moduleEntries) {
      const module = entry.module
      const key = module.libraryId ?? 'local'
      const name = module.libraryName ?? (key === 'local' ? '本地函数' : '导入函数')
      const existing = byLibrary.get(key)
      const group: FunctionLibraryGroup = existing ?? {
        id: key,
        name,
        source: isBuiltinLibraryGroup(key) ? 'builtin' : entry.source,
        modules: [],
      }
      if (!isBuiltinLibraryGroup(key)) {
        group.source = mergeLibrarySource(group.source, entry.source)
      }
      const matchesModule =
        !needle ||
        module.name.toLowerCase().includes(needle) ||
        module.description.toLowerCase().includes(needle)
      const matchingMethods = module.methods.filter(
        (method) =>
          !needle ||
          matchesModule ||
          (method.label ?? method.name).toLowerCase().includes(needle) ||
          method.name.toLowerCase().includes(needle),
      )
      const getter = moduleGetter(module)
      const matchesGetter =
        !needle ||
        matchesModule ||
        (getter &&
          (getter.name.toLowerCase().includes(needle) ||
            (getter.label ?? '').toLowerCase().includes(needle) ||
            'getter'.includes(needle) ||
            getter.fields.some(
              (field) =>
                field.id.toLowerCase().includes(needle) ||
                (field.label ?? '').toLowerCase().includes(needle),
            )))
      if (matchesModule || matchingMethods.length > 0 || matchesGetter) {
        group.modules.push({
          ...module,
          methods: matchingMethods,
        })
      }
      byLibrary.set(key, group)
    }
    return [...byLibrary.values()]
      .filter((group) => group.modules.length > 0)
      .sort((left, right) => {
        const order = [
          'builtin-base',
          'builtin-filter',
          'builtin-measure',
          'builtin-power',
          'builtin-control',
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
  }, [moduleEntries, query])

  const count = groups.reduce(
    (sum, group) =>
      sum +
      group.modules.reduce(
        (moduleSum, module) => moduleSum + module.methods.length + (moduleGetter(module) ? 1 : 0),
        0,
      ),
    0,
  )

  const handleAdd = (module: FunctionModuleDefinition, methodName: string) => {
    if (running) {
      return
    }
    const center = placementRef?.current?.() ?? { x: 0, y: 0 }
    addFunctionCallInstance(module, methodName, { x: center.x - 120, y: center.y - 70 })
  }

  const handleDragStart = (
    event: DragEvent<HTMLButtonElement>,
    module: FunctionModuleDefinition,
    methodName: string,
  ) => {
    event.dataTransfer.setData(
      'application/x-sim-function-call',
      JSON.stringify({ moduleId: module.id, method: methodName }),
    )
    event.dataTransfer.effectAllowed = 'move'
  }

  const handleSave = (module: FunctionModuleDefinition) => {
    const builtin = builtinFunctionModules.find((entry) => entry.id === module.id)
    const existing = builtin
      ? undefined
      : loadLocalFunctionModules().find((entry) => entry.id === module.id)
    const saved = structuredClone(module)
    if (builtin) {
      const existingIds = new Set([
        ...builtinFunctionModules.map((entry) => entry.id),
        ...loadLocalFunctionModules().map((entry) => entry.id),
        ...(useProjectStore.getState().project.functionModules ?? []).map((entry) => entry.id),
      ])
      saved.id = uniqueSemanticId(
        toSnakeCaseId(module.id.replace(/^builtin\.module\./, '')) || 'function',
        existingIds,
        'function',
      )
      if (saved.name === builtin.name) {
        saved.name = `${builtin.name}（副本）`
      }
      if ((saved.libraryName ?? '') === builtin.libraryName) {
        saved.libraryName = '本地函数'
      }
      saved.libraryId = 'local'
    }
    upsertLocalFunctionModule(saved)
    const synced = useProjectStore.getState().syncFunctionModule(saved)
    setLocalModules(loadLocalFunctionModules())
    setLibraryGroupExpanded(groupExpansionKey(saved.libraryId ?? 'local'), true)
    setDialogInitial(null)
    pushNotice(
      builtin
        ? `已从内置函数对象创建本地副本「${saved.name}」`
        : existing
          ? `已更新函数对象「${saved.name}」${synced > 0 ? `，同步 ${synced} 个调用节点` : ''}`
          : `已添加函数对象「${saved.name}」到${saved.libraryName ?? '本地函数'}`,
      'info',
    )
  }

  const handleDeleteModule = (module: FunctionModuleDefinition) => {
    if (running) {
      pushNotice('运行中不可删除函数对象，请先暂停', 'warning')
      return
    }
    if (isBuiltinModule(module)) {
      pushNotice('内置函数对象不可删除；编辑保存会创建本地副本', 'warning')
      return
    }
    if (
      !window.confirm(
        `从本地函数库删除函数对象「${module.name}」？
工程中已放置的调用节点会保留工程内模块副本，仍可继续使用。`,
      )
    ) {
      return
    }
    removeLocalFunctionModule(module.id)
    setLocalModules(loadLocalFunctionModules())
    pushNotice(`已从本地函数库移除函数对象「${module.name}」`, 'info')
  }

  const handleDeleteGroup = (group: FunctionLibraryGroup) => {
    if (running) {
      pushNotice('运行中不可删除函数库，请先暂停', 'warning')
      return
    }
    if (group.id.startsWith('builtin')) {
      pushNotice('内置函数库不可删除', 'warning')
      return
    }
    const libraryModules = localModules.filter((entry) => (entry.libraryId ?? 'local') === group.id)
    if (
      !window.confirm(
        `删除函数库「${group.name}」及其 ${libraryModules.length} 个本地函数对象？
工程中已放置的调用节点会保留工程内模块副本。`,
      )
    ) {
      return
    }
    removeLocalFunctionModuleLibrary(group.id)
    setLocalModules(loadLocalFunctionModules())
    pushNotice(`已删除函数库「${group.name}」`, 'info')
  }

  const handleExport = async (group: FunctionLibraryGroup) => {
    const libraryModules = moduleEntries
      .filter((entry) => (entry.module.libraryId ?? 'local') === group.id)
      .map((entry) => entry.module)
    const pkg = {
      format: 'loopsong-function-module-library' as const,
      version: 1 as const,
      id: group.id,
      name: group.name,
      modules: libraryModules.map((entry) => ({
        ...structuredClone(entry),
        libraryId: group.id,
        libraryName: group.name,
      })),
    }
    const result = await saveTextFile({
      fileName: `${sanitizeFileName(group.name)}.functions.json`,
      content: JSON.stringify(pkg, null, 2),
      mime: 'application/json',
      description: 'LoopSong 函数对象库 JSON',
      extensions: ['.json'],
    })
    if (result.ok) {
      pushNotice(
        result.method === 'handle'
          ? `已保存函数库「${group.name}」到「${result.fileName}」（${libraryModules.length} 个函数对象）`
          : `已导出函数库「${group.name}」（${libraryModules.length} 个函数对象）`,
        'info',
      )
    } else if (!result.canceled) {
      pushNotice(result.error ?? '导出函数库失败', 'error')
    }
  }

  const importJsonPackage = async (file: File): Promise<number> => {
    const parsed = parseFunctionModulePackage(await readFileAsText(file))
    const existing = loadLocalFunctionModules()
    const existingIds = new Set([
      ...builtinFunctionModules.map((entry) => entry.id),
      ...existing.map((entry) => entry.id),
      ...(useProjectStore.getState().project.functionModules ?? []).map((entry) => entry.id),
    ])
    const existingLibraryIds = new Set([
      'builtin-base',
      'builtin-filter',
      'builtin-measure',
      'builtin-power',
      'builtin-control',
      ...existing.map((entry) => entry.libraryId).filter((id): id is string => Boolean(id)),
    ])
    const libraryId = parsed.id && !existingLibraryIds.has(parsed.id) ? parsed.id : createId('lib')
    const modules = parsed.modules.map((entry) => {
      const next = structuredClone(entry)
      if (existingIds.has(next.id) || next.id.startsWith('builtin.')) {
        next.id = uniqueSemanticId(
          toSnakeCaseId(
            next.id.startsWith('builtin.') ? next.id.replace(/^builtin\.module\./, '') : next.id,
          ) || 'function',
          existingIds,
          'function',
        )
      }
      existingIds.add(next.id)
      next.libraryId = libraryId
      next.libraryName = parsed.name
      return next
    })
    for (const entry of modules) {
      upsertLocalFunctionModule(entry)
    }
    setLibraryGroupExpanded(groupExpansionKey(libraryId), true)
    return modules.length
  }

  const handleImport = async (files: File[]) => {
    const jsonFiles = files.filter((file) => file.name.toLowerCase().endsWith('.json'))
    const sourceFiles = files.filter((file) => isJsSourceFile(file.name))
    if (jsonFiles.length === 0 && sourceFiles.length === 0) {
      pushNotice('请选择 .js 源码，或导出的函数库 JSON', 'warning')
      return
    }
    try {
      let imported = 0
      for (const file of jsonFiles) {
        imported += await importJsonPackage(file)
      }
      if (imported > 0) {
        setLocalModules(loadLocalFunctionModules())
        pushNotice(`已导入 ${imported} 个函数对象`, 'info')
      }
      if (sourceFiles.length > 0) {
        const sources = await Promise.all(
          sourceFiles.map(async (file) => ({
            name: file.name,
            content: await readFileAsText(file),
          })),
        )
        const combined = sources
          .map((entry) => `// ── ${entry.name} ──\n${entry.content}`)
          .join('\n\n')
        const baseName = sources[0]?.name.replace(/\.[^.]+$/, '') || '导入函数对象'
        setDialogInitial(createFunctionModuleFromSource(baseName, combined))
      }
    } catch (error) {
      pushNotice(error instanceof Error ? error.message : '导入函数库失败', 'error')
    }
  }

  return (
    <aside className="panel function-library" aria-label="函数库">
      {!hideHeader && (
        <header className="panel-header">
          <h2>函数库</h2>
          <span className="panel-count">{count}</span>
        </header>
      )}

      <label className="palette-search">
        <span className="sr-only">搜索函数对象</span>
        <input
          type="search"
          placeholder="搜索函数对象或方法"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </label>

      <div className="component-library-import">
        <button
          className="btn btn-small btn-primary component-import-btn"
          type="button"
          disabled={running}
          onClick={() => setDialogInitial(createEmptyFunctionModule())}
        >
          + 新建函数对象
        </button>
        <button
          className="btn btn-small component-import-btn"
          type="button"
          disabled={running}
          onClick={() => fileInputRef.current?.click()}
        >
          导入 .js / .json
        </button>
        <input
          ref={fileInputRef}
          data-testid="function-library-file-input"
          type="file"
          accept=".js,.mjs,.cjs,.json,application/json"
          multiple
          hidden
          onChange={(event) => {
            const files = [...(event.target.files ?? [])]
            event.target.value = ''
            if (files.length > 0) {
              void handleImport(files)
            }
          }}
        />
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
                const bodyId = `function-group-${group.id.replace(/[^a-zA-Z0-9_-]/g, '_')}`
                const hasLocalModules = localModules.some(
                  (entry) => (entry.libraryId ?? 'local') === group.id,
                )
                return (
                  <section
                    className={`palette-category function-library-group${expanded ? '' : ' is-collapsed'}`}
                    key={group.id}
                    style={{ '--cat-color': FUNCTION_COLOR } as CSSProperties}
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
                      <span className="cat-count">
                        {group.modules.reduce((sum, module) => sum + module.methods.length, 0)}
                      </span>
                      <button
                        className="function-export-btn"
                        type="button"
                        aria-label={`导出函数库 ${group.name}`}
                        title="导出函数库"
                        onClick={() => void handleExport(group)}
                      >
                        ⤓
                      </button>
                      {!group.id.startsWith('builtin') && hasLocalModules && (
                        <button
                          className="component-delete-btn"
                          type="button"
                          disabled={running}
                          aria-label={`删除函数库 ${group.name}`}
                          title="删除函数库"
                          onClick={() => handleDeleteGroup(group)}
                        >
                          ×
                        </button>
                      )}
                    </header>
                    {expanded && (
                      <div className="library-group-body" id={bodyId}>
                        {group.modules.map((module) => {
                          const source = moduleSources.get(module.id)
                          const getter = moduleGetter(module)
                          return (
                            <div className="function-module-card" key={module.id}>
                              <div className="function-module-header">
                                <span className="function-module-name" title={module.description}>
                                  {module.name}
                                </span>
                                <button
                                  className="function-edit-btn"
                                  type="button"
                                  disabled={running}
                                  aria-label={`编辑函数对象 ${module.name}`}
                                  title={
                                    isBuiltinModule(module)
                                      ? '查看内置函数对象；保存时创建本地副本'
                                      : '编辑函数对象'
                                  }
                                  onClick={() => setDialogInitial(structuredClone(module))}
                                >
                                  ✎
                                </button>
                                {!isBuiltinModule(module) &&
                                  source === 'local' &&
                                  localModuleIds.has(module.id) && (
                                    <button
                                      className="component-delete-btn"
                                      type="button"
                                      disabled={running}
                                      aria-label={`删除函数对象 ${module.name}`}
                                      title="删除函数对象"
                                      onClick={() => handleDeleteModule(module)}
                                    >
                                      ×
                                    </button>
                                  )}
                              </div>
                              <div className="function-special-hooks" aria-label="特殊固定钩子">
                                <div
                                  className="function-hook function-hook-init"
                                  data-function-hook="init"
                                  title="特殊固定钩子 init：实例创建 / 仿真复位时自动调用，接收初始化参数；不作为画布调用节点"
                                >
                                  <span className="function-hook-badge">init</span>
                                  <span className="function-hook-label">初始化钩子</span>
                                  <span className="function-hook-meta">
                                    自动 · {module.params.length} 参数
                                  </span>
                                </div>
                                {getter && (
                                  <button
                                    className="palette-item function-hook function-hook-getter"
                                    data-function-hook="getter"
                                    type="button"
                                    draggable={!running}
                                    disabled={running}
                                    title={
                                      running
                                        ? '运行中不可修改拓扑'
                                        : `${module.name} · 特殊 getter ${getter.label ?? getter.name}（只读快照；拖拽或单击添加，可在属性面板勾选输出字段）`
                                    }
                                    onClick={() => handleAdd(module, getter.name)}
                                    onDragStart={(event) =>
                                      handleDragStart(event, module, getter.name)
                                    }
                                  >
                                    <span className="function-hook-badge is-getter">getter</span>
                                    <span className="item-label">
                                      {getter.label ?? getter.name}
                                    </span>
                                    <span className="item-type">{getter.fields.length} 字段</span>
                                  </button>
                                )}
                              </div>
                              {module.methods.length > 0 && (
                                <div className="function-method-label">普通方法</div>
                              )}
                              <ul className="palette-items">
                                {module.methods.map((method) => (
                                  <li
                                    className="component-item-row function-item-row"
                                    key={method.name}
                                  >
                                    <button
                                      className="palette-item"
                                      type="button"
                                      draggable={!running}
                                      disabled={running}
                                      title={
                                        running
                                          ? '运行中不可修改拓扑'
                                          : `${module.name} · ${method.description || method.label || method.name}（拖拽或单击添加）`
                                      }
                                      onClick={() => handleAdd(module, method.name)}
                                      onDragStart={(event) =>
                                        handleDragStart(event, module, method.name)
                                      }
                                    >
                                      <span className="item-grip" aria-hidden="true" />
                                      <span className="item-label">
                                        {method.label ?? method.name}
                                      </span>
                                      <span className="item-type">
                                        {method.inputs.length}→{method.outputs.length}
                                      </span>
                                    </button>
                                  </li>
                                ))}
                              </ul>
                            </div>
                          )
                        })}
                      </div>
                    )}
                  </section>
                )
              })}
            </section>
          )
        })}
        {groups.length === 0 && (
          <p className="palette-no-result">
            {query.trim() ? '没有匹配的函数对象' : '还没有函数对象。导入 .js，或新建对象。'}
          </p>
        )}
      </div>

      {dialogInitial && (
        <FunctionModuleDialog
          initial={dialogInitial}
          isBuiltin={isBuiltinModule(dialogInitial)}
          onSave={handleSave}
          onClose={() => setDialogInitial(null)}
        />
      )}
    </aside>
  )
}
