import { useEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent } from 'react'
import { FUNCTION_COLOR } from '../functions/definitions'
import {
  createEmptyFunctionDefinition,
  createFunctionFromJsSources,
  isJsFunctionSource,
} from '../functions/import'
import {
  buildFunctionLibraryPackage,
  FUNCTIONS_CHANGED_EVENT,
  loadLocalFunctions,
  parseFunctionLibraryPackage,
  removeLocalFunction,
  removeLocalFunctionLibrary,
  saveLocalFunctions,
  upsertLocalFunction,
} from '../functions/library'
import { builtinFunctions, isBuiltinFunctionId } from '../functions/presets'
import type { FunctionDefinition } from '../functions/types'
import { createId } from '../lib/id'
import { downloadText, readFileAsText, sanitizeFileName } from '../store/persistence'
import { useEngineStore } from '../store/engineStore'
import { useProjectStore } from '../store/projectStore'
import { useUiStore } from '../store/uiStore'
import { usePlacementContext } from './placement'
import FunctionBindingDialog from './FunctionBindingDialog'

interface FunctionGroup {
  id: string
  name: string
  functions: FunctionDefinition[]
}

function groupKey(entry: FunctionDefinition): string {
  return entry.libraryId ?? 'local'
}

function groupName(entry: FunctionDefinition): string {
  return entry.libraryName ?? (groupKey(entry) === 'local' ? '本地函数' : '导入函数')
}

export default function FunctionLibrary({ hideHeader = false }: { hideHeader?: boolean }) {
  const [query, setQuery] = useState('')
  const [localFunctions, setLocalFunctions] = useState<FunctionDefinition[]>(() =>
    loadLocalFunctions(),
  )
  const [dialogInitial, setDialogInitial] = useState<FunctionDefinition | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const placementRef = usePlacementContext()
  const addFunctionInstance = useProjectStore((state) => state.addFunctionInstance)
  const running = useEngineStore((state) => state.status.running)
  const pushNotice = useUiStore((state) => state.pushNotice)

  useEffect(() => {
    const refresh = () => setLocalFunctions(loadLocalFunctions())
    window.addEventListener(FUNCTIONS_CHANGED_EVENT, refresh)
    return () => window.removeEventListener(FUNCTIONS_CHANGED_EVENT, refresh)
  }, [])

  const allFunctions = useMemo<FunctionDefinition[]>(
    () => [
      ...builtinFunctions,
      ...localFunctions.filter((entry) => !isBuiltinFunctionId(entry.id)),
    ],
    [localFunctions],
  )

  const groups = useMemo<FunctionGroup[]>(() => {
    const needle = query.trim().toLowerCase()
    const byLibrary = new Map<string, FunctionGroup>()
    for (const entry of allFunctions) {
      const key = groupKey(entry)
      const group = byLibrary.get(key) ?? {
        id: key,
        name: groupName(entry),
        functions: [],
      }
      if (
        !needle ||
        entry.name.toLowerCase().includes(needle) ||
        entry.description.toLowerCase().includes(needle)
      ) {
        group.functions.push(entry)
      }
      byLibrary.set(key, group)
    }
    return [...byLibrary.values()]
      .map((group) => ({
        ...group,
        functions: [...group.functions].sort((left, right) =>
          left.name.localeCompare(right.name, 'zh-CN'),
        ),
      }))
      .filter((group) => group.functions.length > 0)
      .sort((left, right) => {
        if (left.id === 'local') {
          return right.id === 'local' ? 0 : -1
        }
        if (right.id === 'local') {
          return 1
        }
        return left.name.localeCompare(right.name, 'zh-CN')
      })
  }, [allFunctions, query])

  const count = groups.reduce((sum, group) => sum + group.functions.length, 0)

  const handleAdd = (entry: FunctionDefinition) => {
    if (running) {
      return
    }
    const center = placementRef?.current?.() ?? { x: 0, y: 0 }
    addFunctionInstance(entry.id, { x: center.x - 110, y: center.y - 70 }, entry)
  }

  const handleDragStart = (event: DragEvent<HTMLButtonElement>, entry: FunctionDefinition) => {
    event.dataTransfer.setData('application/x-sim-function', entry.id)
    event.dataTransfer.effectAllowed = 'move'
  }

  const handleSave = (definition: FunctionDefinition) => {
    const builtin = builtinFunctions.find((entry) => entry.id === definition.id)
    const existing = builtin
      ? undefined
      : loadLocalFunctions().find((entry) => entry.id === definition.id)
    const saved = structuredClone(definition)
    if (builtin) {
      saved.id = createId('fn')
      if (saved.name === builtin.name) {
        saved.name = `${builtin.name}（副本）`
      }
      if ((saved.libraryName ?? '') === builtin.libraryName) {
        saved.libraryName = '本地函数'
      }
      saved.libraryId = 'local'
    }
    if (
      !existing &&
      (saved.libraryId ?? 'local') === 'local' &&
      (saved.libraryName ?? '本地函数') !== '本地函数'
    ) {
      saved.libraryId = createId('lib')
    }
    upsertLocalFunction(saved)
    if (existing) {
      const key = saved.libraryId ?? 'local'
      const renamed = loadLocalFunctions().map((entry) =>
        (entry.libraryId ?? 'local') === key
          ? { ...entry, libraryName: saved.libraryName ?? '本地函数' }
          : entry,
      )
      saveLocalFunctions(renamed)
    }
    const persisted = loadLocalFunctions().find((entry) => entry.id === saved.id)
    if (
      !persisted ||
      persisted.name !== saved.name ||
      persisted.implementation !== saved.implementation
    ) {
      setLocalFunctions(loadLocalFunctions())
      pushNotice(
        '函数未能写入 localStorage：可能空间不足或浏览器禁用了本地存储，请清理空间后重试',
        'error',
      )
      return
    }
    const synced = useProjectStore.getState().syncFunctionDefinition(saved)
    setLocalFunctions(loadLocalFunctions())
    setDialogInitial(null)
    pushNotice(
      builtin
        ? `已从样例创建本地函数「${saved.name}」`
        : existing
          ? `已更新函数「${saved.name}」${synced > 0 ? `，同步 ${synced} 个工程实例` : ''}`
          : `已添加函数「${saved.name}」到${saved.libraryName ?? '本地函数'}`,
      'info',
    )
  }

  const handleDelete = (entry: FunctionDefinition) => {
    if (running) {
      pushNotice('运行中不可删除函数，请先暂停', 'warning')
      return
    }
    if (isBuiltinFunctionId(entry.id)) {
      pushNotice('内置算法示例不可删除；编辑保存会创建本地副本', 'warning')
      return
    }
    if (
      !window.confirm(
        `从本地函数库删除「${entry.name}」？
工程中已放置的实例会保留函数副本，仍可继续使用。`,
      )
    ) {
      return
    }
    removeLocalFunction(entry.id)
    setLocalFunctions(loadLocalFunctions())
    pushNotice(`已从本地函数库移除「${entry.name}」，工程内已放置实例保留副本`, 'info')
  }

  const handleDeleteGroup = (group: FunctionGroup) => {
    if (running) {
      pushNotice('运行中不可删除函数库，请先暂停', 'warning')
      return
    }
    if (group.id === 'builtin') {
      pushNotice('算法示例不可删除', 'warning')
      return
    }
    const libraryFunctions = localFunctions.filter((entry) => groupKey(entry) === group.id)
    if (
      !window.confirm(
        `删除函数库「${group.name}」及其 ${libraryFunctions.length} 个本地函数？
工程中已放置的实例会保留函数副本。`,
      )
    ) {
      return
    }
    removeLocalFunctionLibrary(group.id)
    setLocalFunctions(loadLocalFunctions())
    pushNotice(`已删除函数库「${group.name}」`, 'info')
  }

  const handleExport = (group: FunctionGroup) => {
    const libraryFunctions = allFunctions.filter((entry) => groupKey(entry) === group.id)
    const pkg = buildFunctionLibraryPackage(group.id, group.name, libraryFunctions)
    downloadText(
      `${sanitizeFileName(group.name)}.functions.json`,
      JSON.stringify(pkg, null, 2),
      'application/json',
    )
    pushNotice(`已导出函数库「${group.name}」（${libraryFunctions.length} 个函数）`, 'info')
  }

  const importJsonPackage = async (file: File): Promise<number> => {
    const parsed = parseFunctionLibraryPackage(await readFileAsText(file))
    const existing = loadLocalFunctions()
    const existingIds = new Set([
      ...builtinFunctions.map((entry) => entry.id),
      ...existing.map((entry) => entry.id),
    ])
    const existingLibraryIds = new Set([
      'builtin',
      ...existing.map((entry) => entry.libraryId).filter((id): id is string => Boolean(id)),
    ])
    const libraryId = parsed.id && !existingLibraryIds.has(parsed.id) ? parsed.id : createId('lib')
    const functions = parsed.functions.map((entry) => {
      const next = structuredClone(entry)
      if (isBuiltinFunctionId(next.id) || existingIds.has(next.id)) {
        next.id = createId('fn')
      }
      existingIds.add(next.id)
      next.libraryId = libraryId
      next.libraryName = parsed.name
      return next
    })
    for (const entry of functions) {
      upsertLocalFunction(entry)
    }
    return functions.length
  }

  const handleImport = async (files: File[]) => {
    const jsonFiles = files.filter((file) => file.name.toLowerCase().endsWith('.json'))
    const sourceFiles = files.filter((file) => isJsFunctionSource(file.name))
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
        setLocalFunctions(loadLocalFunctions())
        pushNotice(`已导入 ${imported} 个函数`, 'info')
      }
      if (sourceFiles.length > 0) {
        const sources = await Promise.all(
          sourceFiles.map(async (file) => ({
            name: file.name,
            content: await readFileAsText(file),
          })),
        )
        setDialogInitial(createFunctionFromJsSources(sources))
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
        <span className="sr-only">搜索函数</span>
        <input
          type="search"
          placeholder="搜索函数"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </label>

      <div className="component-library-import">
        <div className="function-library-actions">
          <button
            className="btn btn-small btn-primary component-import-btn"
            type="button"
            disabled={running}
            onClick={() => setDialogInitial(createEmptyFunctionDefinition())}
          >
            + 新建函数
          </button>
          <button
            className="btn btn-small component-import-btn"
            type="button"
            disabled={running}
            onClick={() => fileInputRef.current?.click()}
          >
            导入 / 绑定
          </button>
        </div>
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
        {groups.map((group) => (
          <section
            className="palette-category function-library-group"
            key={group.id}
            style={{ '--cat-color': FUNCTION_COLOR } as CSSProperties}
          >
            <header className="palette-category-header">
              <span className="cat-dot" aria-hidden="true" />
              <h3>{group.name}</h3>
              <span className="cat-count">{group.functions.length}</span>
              <button
                className="function-export-btn"
                type="button"
                aria-label={`导出函数库 ${group.name}`}
                title="导出函数库"
                onClick={() => handleExport(group)}
              >
                ⤓
              </button>
              {group.id !== 'builtin' && (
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
            <ul className="palette-items">
              {group.functions.map((entry) => (
                <li className="component-item-row function-item-row" key={entry.id}>
                  <button
                    className="palette-item"
                    type="button"
                    draggable={!running}
                    disabled={running}
                    title={
                      running
                        ? '运行中不可修改拓扑'
                        : `${entry.description || entry.name}（拖拽或单击添加）`
                    }
                    onClick={() => handleAdd(entry)}
                    onDragStart={(event) => handleDragStart(event, entry)}
                  >
                    <span className="item-grip" aria-hidden="true" />
                    <span className="item-label">{entry.name}</span>
                    <span className="item-type">
                      {entry.inputs.length}→{entry.outputs.length}
                    </span>
                  </button>
                  <button
                    className="function-edit-btn"
                    type="button"
                    disabled={running}
                    aria-label={`编辑函数 ${entry.name}`}
                    title={
                      isBuiltinFunctionId(entry.id)
                        ? '查看示例；保存时创建本地副本'
                        : '编辑函数绑定'
                    }
                    onClick={() => setDialogInitial(structuredClone(entry))}
                  >
                    ✎
                  </button>
                  {!isBuiltinFunctionId(entry.id) && (
                    <button
                      className="component-delete-btn"
                      type="button"
                      disabled={running}
                      aria-label={`删除函数 ${entry.name}`}
                      title="删除函数"
                      onClick={() => handleDelete(entry)}
                    >
                      ×
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </section>
        ))}
        {groups.length === 0 && (
          <p className="palette-no-result">
            {query.trim() ? '没有匹配的函数' : '还没有函数。导入 .js，或新建并绑定实现。'}
          </p>
        )}
      </div>

      <p className="palette-hint">
        {running ? '运行中：暂停后可放置函数' : '算法示例可直接使用；编辑示例会另存为本地副本'}
      </p>

      {dialogInitial && (
        <FunctionBindingDialog
          initial={dialogInitial}
          isBuiltin={isBuiltinFunctionId(dialogInitial.id)}
          onSave={handleSave}
          onClose={() => setDialogInitial(null)}
        />
      )}
    </aside>
  )
}
