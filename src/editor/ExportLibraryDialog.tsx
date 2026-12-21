import { useEffect, useMemo, useState } from 'react'
import { useDialogFocus } from '../lib/useDialogFocus'
import { sanitizeFileName, saveTextFile } from '../store/persistence'
import { useProjectStore } from '../store/projectStore'
import { useUiStore } from '../store/uiStore'
import {
  buildExportBundle,
  collectExportableComponents,
  collectExportableFunctions,
  librarySourceLabel,
  type ExportableComponent,
  type ExportableFunctionModule,
  type LibraryEntrySource,
} from './libraryExport'

interface ExportLibraryDialogProps {
  onClose: () => void
}

const SOURCE_ORDER: Record<LibraryEntrySource, number> = {
  builtin: 0,
  project: 1,
  local: 2,
}

interface ExportGroup<T> {
  key: string
  label: string
  items: T[]
}

function matchesQuery(text: string, needle: string): boolean {
  return needle.length === 0 || text.toLowerCase().includes(needle)
}

function groupEntries<T>(
  entries: T[],
  getSource: (entry: T) => LibraryEntrySource,
  getGroupName: (entry: T) => string,
  getName: (entry: T) => string,
): Array<ExportGroup<T>> {
  const sorted = [...entries].sort((left, right) => {
    const sourceDiff = SOURCE_ORDER[getSource(left)] - SOURCE_ORDER[getSource(right)]
    if (sourceDiff !== 0) {
      return sourceDiff
    }
    const groupDiff = getGroupName(left).localeCompare(getGroupName(right), 'zh-CN')
    if (groupDiff !== 0) {
      return groupDiff
    }
    return getName(left).localeCompare(getName(right), 'zh-CN')
  })
  const groups: Array<ExportGroup<T>> = []
  const byKey = new Map<string, ExportGroup<T>>()
  for (const entry of sorted) {
    const source = getSource(entry)
    const groupName = getGroupName(entry)
    const key = `${source}:${groupName}`
    let group = byKey.get(key)
    if (!group) {
      group = {
        key,
        label: `${librarySourceLabel(source)} · ${groupName}`,
        items: [],
      }
      byKey.set(key, group)
      groups.push(group)
    }
    group.items.push(entry)
  }
  return groups
}

export default function ExportLibraryDialog({ onClose }: ExportLibraryDialogProps) {
  const dialogRef = useDialogFocus<HTMLDivElement>()
  const project = useProjectStore((state) => state.project)
  const pushNotice = useUiStore((state) => state.pushNotice)
  const [exportName, setExportName] = useState(() => `${project.meta.name} 导出库`)
  const [query, setQuery] = useState('')
  const [selectedComponentIds, setSelectedComponentIds] = useState<Set<string>>(() => new Set())
  const [selectedFunctionIds, setSelectedFunctionIds] = useState<Set<string>>(() => new Set())
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [onClose])

  const componentEntries = useMemo(() => collectExportableComponents(project), [project])
  const functionEntries = useMemo(() => collectExportableFunctions(project), [project])
  const needle = query.trim().toLowerCase()
  const filteredComponents = useMemo(
    () =>
      componentEntries.filter(
        (entry) =>
          matchesQuery(entry.component.name, needle) ||
          matchesQuery(entry.component.id, needle) ||
          matchesQuery(entry.component.description, needle),
      ),
    [componentEntries, needle],
  )
  const filteredFunctions = useMemo(
    () =>
      functionEntries.filter(
        (entry) =>
          matchesQuery(entry.module.name, needle) ||
          matchesQuery(entry.module.id, needle) ||
          matchesQuery(entry.module.description, needle),
      ),
    [functionEntries, needle],
  )
  const componentGroups = useMemo(
    () =>
      groupEntries<ExportableComponent>(
        filteredComponents,
        (entry) => entry.source,
        (entry) => entry.groupName,
        (entry) => entry.component.name,
      ),
    [filteredComponents],
  )
  const functionGroups = useMemo(
    () =>
      groupEntries<ExportableFunctionModule>(
        filteredFunctions,
        (entry) => entry.source,
        (entry) => entry.groupName,
        (entry) => entry.module.name,
      ),
    [filteredFunctions],
  )
  const resolvedBundle = useMemo(
    () => buildExportBundle(project, exportName, selectedComponentIds, selectedFunctionIds),
    [exportName, project, selectedComponentIds, selectedFunctionIds],
  )
  const hasSelection = resolvedBundle.components.length + resolvedBundle.functions.length > 0
  const canExport = !busy && exportName.trim().length > 0 && hasSelection

  const toggleComponent = (id: string, checked: boolean) => {
    setSelectedComponentIds((current) => {
      const next = new Set(current)
      if (checked) {
        next.add(id)
      } else {
        next.delete(id)
      }
      return next
    })
  }

  const toggleFunction = (id: string, checked: boolean) => {
    setSelectedFunctionIds((current) => {
      const next = new Set(current)
      if (checked) {
        next.add(id)
      } else {
        next.delete(id)
      }
      return next
    })
  }

  const handleExport = async () => {
    if (!canExport) {
      return
    }
    const bundle = buildExportBundle(project, exportName, selectedComponentIds, selectedFunctionIds)
    setBusy(true)
    try {
      const result = await saveTextFile({
        fileName: `${sanitizeFileName(bundle.name)}.library.json`,
        content: JSON.stringify(bundle, null, 2),
        mime: 'application/json',
        description: 'LoopSong 组件与函数库 JSON',
        extensions: ['.json'],
      })
      if (result.ok) {
        const summary = `${bundle.components.length} 个组件，${bundle.functions.length} 个函数对象`
        pushNotice(
          result.method === 'handle'
            ? `已保存组件与函数库「${bundle.name}」到「${result.fileName}」（${summary}）`
            : `已导出组件与函数库「${bundle.name}」（${summary}）`,
          'info',
        )
        setBusy(false)
        onClose()
        return
      }
      if (!result.canceled) {
        pushNotice(result.error ?? '导出组件与函数库失败', 'error')
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose()
        }
      }}
    >
      <div
        ref={dialogRef}
        className="modal export-library-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="export-library-title"
        data-testid="export-library-dialog"
      >
        <header className="modal-header">
          <h2 id="export-library-title">导出组件与函数库</h2>
          <button className="icon-btn" type="button" onClick={onClose} aria-label="关闭">
            ✕
          </button>
        </header>

        <div className="modal-body export-library-body">
          <p className="field-help">
            勾选要导出的组件和函数对象。选中的组件会自动包含其嵌套依赖组件以及内部引用的函数对象；
            导出的 <code>.library.json</code> 文件可在组件库或函数库中导入。
          </p>

          <label className="field-row">
            <span className="field-label">导出名称</span>
            <span className="field-control">
              <input
                className="field-input"
                value={exportName}
                data-autofocus
                onChange={(event) => setExportName(event.target.value)}
              />
            </span>
          </label>

          <label className="palette-search export-library-search">
            <span className="sr-only">搜索组件或函数对象</span>
            <input
              type="search"
              placeholder="搜索组件或函数对象"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>

          <div className="export-library-columns">
            <section className="export-library-section" aria-label="组件">
              <header className="export-library-section-header">
                <h3>
                  组件
                  <span className="badge">
                    {selectedComponentIds.size} / {componentEntries.length}
                  </span>
                </h3>
                <div className="export-library-section-actions">
                  <button
                    className="btn btn-small"
                    type="button"
                    disabled={filteredComponents.length === 0}
                    onClick={() =>
                      setSelectedComponentIds((current) => {
                        const next = new Set(current)
                        for (const entry of filteredComponents) {
                          next.add(entry.component.id)
                        }
                        return next
                      })
                    }
                  >
                    全选
                  </button>
                  <button
                    className="btn btn-small"
                    type="button"
                    disabled={selectedComponentIds.size === 0}
                    onClick={() => setSelectedComponentIds(new Set())}
                  >
                    清空
                  </button>
                </div>
              </header>
              <div className="export-library-list">
                {componentGroups.length === 0 && <p className="field-help">没有匹配的组件</p>}
                {componentGroups.map((group) => (
                  <div className="export-library-group" key={group.key}>
                    <div className="export-library-group-title">{group.label}</div>
                    {group.items.map((entry) => (
                      <label
                        className="field-checkbox export-library-item"
                        key={entry.component.id}
                      >
                        <input
                          type="checkbox"
                          aria-label={`选择组件 ${entry.component.name}`}
                          checked={selectedComponentIds.has(entry.component.id)}
                          onChange={(event) =>
                            toggleComponent(entry.component.id, event.target.checked)
                          }
                        />
                        <span className="export-library-item-name">{entry.component.name}</span>
                        <span className="export-library-item-id">{entry.component.id}</span>
                      </label>
                    ))}
                  </div>
                ))}
              </div>
            </section>

            <section className="export-library-section" aria-label="函数对象">
              <header className="export-library-section-header">
                <h3>
                  函数对象
                  <span className="badge">
                    {selectedFunctionIds.size} / {functionEntries.length}
                  </span>
                </h3>
                <div className="export-library-section-actions">
                  <button
                    className="btn btn-small"
                    type="button"
                    disabled={filteredFunctions.length === 0}
                    onClick={() =>
                      setSelectedFunctionIds((current) => {
                        const next = new Set(current)
                        for (const entry of filteredFunctions) {
                          next.add(entry.module.id)
                        }
                        return next
                      })
                    }
                  >
                    全选
                  </button>
                  <button
                    className="btn btn-small"
                    type="button"
                    disabled={selectedFunctionIds.size === 0}
                    onClick={() => setSelectedFunctionIds(new Set())}
                  >
                    清空
                  </button>
                </div>
              </header>
              <div className="export-library-list">
                {functionGroups.length === 0 && <p className="field-help">没有匹配的函数对象</p>}
                {functionGroups.map((group) => (
                  <div className="export-library-group" key={group.key}>
                    <div className="export-library-group-title">{group.label}</div>
                    {group.items.map((entry) => (
                      <label className="field-checkbox export-library-item" key={entry.module.id}>
                        <input
                          type="checkbox"
                          aria-label={`选择函数 ${entry.module.name}`}
                          checked={selectedFunctionIds.has(entry.module.id)}
                          onChange={(event) =>
                            toggleFunction(entry.module.id, event.target.checked)
                          }
                        />
                        <span className="export-library-item-name">{entry.module.name}</span>
                        <span className="export-library-item-id">{entry.module.id}</span>
                      </label>
                    ))}
                  </div>
                ))}
              </div>
            </section>
          </div>

          <p className="field-help export-library-summary">
            将导出 {resolvedBundle.components.length} 个组件、{resolvedBundle.functions.length}{' '}
            个函数对象
            {hasSelection ? '' : '（请至少勾选一项）'}
          </p>
        </div>

        <footer className="modal-footer">
          <button className="btn" type="button" onClick={onClose}>
            取消
          </button>
          <button
            className="btn btn-primary"
            type="button"
            disabled={!canExport}
            onClick={() => void handleExport()}
          >
            {busy ? '导出中…' : '导出'}
          </button>
        </footer>
      </div>
    </div>
  )
}
