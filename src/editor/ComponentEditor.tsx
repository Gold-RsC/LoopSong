import { useEffect, useMemo } from 'react'
import { useDialogFocus } from '../lib/useDialogFocus'
import {
  buildComponentLibraryPackage,
  loadLocalComponents,
  upsertLocalComponent,
} from '../components/library'
import { collectComponentDependencies } from '../components/definitions'
import { builtinComponents } from '../components/presets'
import { debugStepEngine, pauseEngine, syncEngineProject } from '../engine/client'
import { sanitizeFileName, saveTextFile } from '../store/persistence'
import { useProjectStore } from '../store/projectStore'
import { useUiStore } from '../store/uiStore'
import { useViewStore } from '../store/viewStore'
import Workspace from './Workspace'

function defaultValueForKind(kind: string): unknown {
  if (kind === 'boolean') {
    return false
  }
  if (kind === 'text') {
    return ''
  }
  if (kind === 'json') {
    return null
  }
  if (kind === 'select') {
    return ''
  }
  return 0
}

const PORT_KIND_OPTIONS = [
  { value: 'number', label: '数值' },
  { value: 'bool', label: '布尔' },
  { value: 'trigger', label: '触发' },
] as const

export default function ComponentEditor() {
  const dialogRef = useDialogFocus<HTMLDivElement>(
    useProjectStore((state) => state.editStack.length > 0),
  )
  const project = useProjectStore((state) => state.project)
  const editStack = useProjectStore((state) => state.editStack)
  const exitComponent = useProjectStore((state) => state.exitComponent)
  const exitComponentEditor = useProjectStore((state) => state.exitComponentEditor)
  const requestFitView = useProjectStore((state) => state.requestFitView)
  const autoLayout = useProjectStore((state) => state.autoLayout)
  const updateComponentMeta = useProjectStore((state) => state.updateComponentMeta)
  const updateComponentPort = useProjectStore((state) => state.updateComponentPort)
  const addComponentPort = useProjectStore((state) => state.addComponentPort)
  const removeComponentPort = useProjectStore((state) => state.removeComponentPort)
  const addComponentParam = useProjectStore((state) => state.addComponentParam)
  const removeComponentParam = useProjectStore((state) => state.removeComponentParam)
  const updateComponentParam = useProjectStore((state) => state.updateComponentParam)
  const beginEdit = useProjectStore((state) => state.beginEdit)
  const endEdit = useProjectStore((state) => state.endEdit)
  const pushNotice = useUiStore((state) => state.pushNotice)

  const componentId = editStack[editStack.length - 1]
  const component = useMemo(
    () => project.components.find((entry) => entry.id === componentId),
    [componentId, project.components],
  )
  const breadcrumb = useMemo(
    () =>
      editStack
        .map((id) => project.components.find((entry) => entry.id === id))
        .filter((entry): entry is NonNullable<typeof entry> => Boolean(entry)),
    [editStack, project.components],
  )

  useEffect(() => {
    if (!componentId) {
      return
    }
    // 组件编辑器内默认展示元件库，方便直接添加内部块（与旧版局部标签状态一致）。
    useViewStore.getState().setLibraryTab('blocks')
    void pauseEngine()
    const timers = [0, 80, 240, 500].map((delay) =>
      window.setTimeout(() => requestFitView(), delay),
    )
    return () => timers.forEach((timer) => window.clearTimeout(timer))
  }, [componentId, requestFitView])

  if (!component) {
    return null
  }

  const handleDebugStep = async () => {
    const result = await syncEngineProject(useProjectStore.getState().project)
    if (!result.ok) {
      pushNotice(
        result.issues.find((issue) => issue.severity === 'error')?.message ?? '工程编译失败',
        'error',
      )
      return
    }
    await debugStepEngine()
  }

  const saveToLibrary = () => {
    const dependencies = collectComponentDependencies(component, project.components)
    const saved = dependencies.filter(
      (dependency) =>
        !dependency.id.startsWith('builtin.') && !dependency.id.startsWith('__inline.'),
    )
    for (const dependency of saved) {
      upsertLocalComponent(dependency)
    }
    return saved.length
  }

  const handleBackdrop = () => {
    saveToLibrary()
    if (editStack.length > 1) {
      exitComponent()
    } else {
      exitComponentEditor()
    }
  }

  const handleBack = () => {
    saveToLibrary()
    if (editStack.length > 1) {
      exitComponent()
    } else {
      exitComponentEditor()
    }
  }

  const handleBreadcrumb = (index: number) => {
    saveToLibrary()
    if (index < 0) {
      exitComponentEditor()
      return
    }
    while (useProjectStore.getState().editStack.length > index + 1) {
      exitComponent()
    }
  }

  const handleExport = async () => {
    const libraryId = component.libraryId ?? 'local'
    const libraryName = component.libraryName ?? '本地组件'
    const all = new Map<string, (typeof builtinComponents)[number]>()
    for (const entry of [...builtinComponents, ...loadLocalComponents(), ...project.components]) {
      all.set(entry.id, entry)
    }
    const libraryComponents = [...all.values()].filter(
      (entry) => (entry.libraryId ?? 'local') === libraryId,
    )
    const pkg = buildComponentLibraryPackage(
      libraryId,
      libraryName,
      libraryComponents.length > 0 ? libraryComponents : [component],
      [...all.values()],
    )
    const result = await saveTextFile({
      fileName: `${sanitizeFileName(libraryName)}.library.json`,
      content: JSON.stringify(pkg, null, 2),
      mime: 'application/json',
      description: 'LoopSong 组件库 JSON',
      extensions: ['.json'],
    })
    if (result.ok) {
      pushNotice(
        result.method === 'handle'
          ? `已保存组件库「${libraryName}」到「${result.fileName}」`
          : `已导出组件库「${libraryName}」`,
        'info',
      )
    } else if (!result.canceled) {
      pushNotice(result.error ?? '导出组件库失败', 'error')
    }
  }

  return (
    <div
      className="component-editor-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          handleBackdrop()
        }
      }}
    >
      <div
        ref={dialogRef}
        className="component-editor-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="component-editor-title"
        data-component-editor="true"
      >
        <header className="component-editor-header">
          <div className="component-editor-breadcrumb" aria-label="组件层级">
            <button type="button" onClick={() => handleBreadcrumb(-1)}>
              工程
            </button>
            {breadcrumb.map((entry, index) => (
              <span key={entry.id}>
                <span className="component-breadcrumb-sep">/</span>
                <button type="button" onClick={() => handleBreadcrumb(index)}>
                  {entry.name}
                </button>
              </span>
            ))}
          </div>
          <div className="component-editor-title-row">
            <span className="component-editor-badge">组件编辑</span>
            <input
              id="component-editor-title"
              className="component-title-input"
              value={component.name}
              aria-label="组件名称"
              onFocus={beginEdit}
              onBlur={endEdit}
              onChange={(event) => updateComponentMeta(component.id, { name: event.target.value })}
            />
            <input
              className="component-description-input"
              value={component.description}
              aria-label="组件说明"
              placeholder="组件说明"
              onFocus={beginEdit}
              onBlur={endEdit}
              onChange={(event) =>
                updateComponentMeta(component.id, {
                  description: event.target.value,
                })
              }
            />
            <select
              className="field-input component-presentation-select"
              aria-label="画布展现"
              title="组件在画布上的展现形式：节点（折叠）或分组（展开显示内部图）"
              value={component.presentation === 'group' ? 'group' : 'node'}
              onFocus={beginEdit}
              onBlur={endEdit}
              onChange={(event) =>
                updateComponentMeta(component.id, {
                  presentation: event.target.value as 'node' | 'group',
                })
              }
            >
              <option value="node">节点</option>
              <option value="group">分组</option>
            </select>
          </div>
          <div className="component-editor-actions">
            <button
              className="btn btn-small component-debug-step-btn"
              type="button"
              onClick={() => void handleDebugStep()}
              title="调试单步：按拓扑序执行当前 tick 内的下一个元件，可在组件编辑器内继续观察内部块"
            >
              ⏯ 调试单步
            </button>
            <button
              className="btn btn-small"
              type="button"
              onClick={autoLayout}
              title="自动布局（Ctrl+Shift+L）"
            >
              自动布局
            </button>
            <button className="btn btn-small" type="button" onClick={requestFitView}>
              适应视图
            </button>
            <button className="btn btn-small" type="button" onClick={() => void handleExport()}>
              导出组件库
            </button>
            <button
              className="btn btn-small"
              type="button"
              onClick={() => {
                saveToLibrary()
                pushNotice(`已保存「${component.name}」到本地组件库`, 'info')
              }}
            >
              保存到本地
            </button>
            <button className="btn btn-small" type="button" onClick={handleBack}>
              返回上层
            </button>
            <button
              className="btn btn-small btn-primary"
              type="button"
              onClick={() => {
                saveToLibrary()
                exitComponentEditor()
              }}
            >
              完成编辑
            </button>
          </div>
        </header>

        <section className="component-config" aria-label="组件接口与参数">
          <div className="component-config-group">
            <div className="component-config-heading">
              <h3>输入接口</h3>
              <button
                className="btn btn-small"
                type="button"
                onClick={() => addComponentPort(component.id, 'input')}
              >
                + 输入
              </button>
            </div>
            {component.inputs.length === 0 && (
              <p className="component-config-empty">还没有输入接口</p>
            )}
            {component.inputs.map((port) => (
              <div className="component-config-row" key={port.id}>
                <span className="component-port-id">{port.id}</span>
                <input
                  className="field-input"
                  value={port.label}
                  aria-label={`输入接口 ${port.id} 名称`}
                  onFocus={beginEdit}
                  onBlur={endEdit}
                  onChange={(event) =>
                    updateComponentPort(component.id, 'input', port.id, {
                      label: event.target.value,
                    })
                  }
                />
                <select
                  className="field-input component-port-kind"
                  value={port.kind ?? 'number'}
                  aria-label={`输入接口 ${port.id} 类型`}
                  onFocus={beginEdit}
                  onBlur={endEdit}
                  onChange={(event) =>
                    updateComponentPort(component.id, 'input', port.id, {
                      kind: event.target.value as 'number' | 'bool' | 'trigger',
                    })
                  }
                >
                  {PORT_KIND_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
                <button
                  className="icon-btn"
                  type="button"
                  aria-label={`删除输入 ${port.id}`}
                  onClick={() => removeComponentPort(component.id, 'input', port.id)}
                >
                  ✕
                </button>
              </div>
            ))}
          </div>

          <div className="component-config-group">
            <div className="component-config-heading">
              <h3>输出接口</h3>
              <button
                className="btn btn-small"
                type="button"
                onClick={() => addComponentPort(component.id, 'output')}
              >
                + 输出
              </button>
            </div>
            {component.outputs.length === 0 && (
              <p className="component-config-empty">还没有输出接口</p>
            )}
            {component.outputs.map((port) => (
              <div className="component-config-row" key={port.id}>
                <span className="component-port-id">{port.id}</span>
                <input
                  className="field-input"
                  value={port.label}
                  aria-label={`输出接口 ${port.id} 名称`}
                  onFocus={beginEdit}
                  onBlur={endEdit}
                  onChange={(event) =>
                    updateComponentPort(component.id, 'output', port.id, {
                      label: event.target.value,
                    })
                  }
                />
                <select
                  className="field-input component-port-kind"
                  value={port.kind ?? 'number'}
                  aria-label={`输出接口 ${port.id} 类型`}
                  onFocus={beginEdit}
                  onBlur={endEdit}
                  onChange={(event) =>
                    updateComponentPort(component.id, 'output', port.id, {
                      kind: event.target.value as 'number' | 'bool' | 'trigger',
                    })
                  }
                >
                  {PORT_KIND_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
                <button
                  className="icon-btn"
                  type="button"
                  aria-label={`删除输出 ${port.id}`}
                  onClick={() => removeComponentPort(component.id, 'output', port.id)}
                >
                  ✕
                </button>
              </div>
            ))}
          </div>

          <div className="component-config-group component-config-params">
            <div className="component-config-heading">
              <h3>组件参数</h3>
              <button
                className="btn btn-small"
                type="button"
                onClick={() => addComponentParam(component.id)}
              >
                + 参数
              </button>
            </div>
            {component.params.length === 0 && <p className="component-config-empty">还没有参数</p>}
            {component.params.map((param) => (
              <div className="component-param-row" key={param.id}>
                <span className="component-port-id">{param.id}</span>
                <input
                  className="field-input component-param-label"
                  value={param.label}
                  aria-label={`参数 ${param.id} 名称`}
                  onFocus={beginEdit}
                  onBlur={endEdit}
                  onChange={(event) =>
                    updateComponentParam(component.id, param.id, {
                      label: event.target.value,
                    })
                  }
                />
                <select
                  className="field-input component-param-kind"
                  value={param.kind}
                  aria-label={`参数 ${param.id} 类型`}
                  onChange={(event) => {
                    const kind = event.target.value as typeof param.kind
                    updateComponentParam(component.id, param.id, {
                      kind,
                      defaultValue: defaultValueForKind(kind),
                    })
                  }}
                >
                  <option value="number">数值</option>
                  <option value="text">文本</option>
                  <option value="boolean">布尔</option>
                  <option value="json">JSON</option>
                  {param.kind === 'select' && <option value="select">选择</option>}
                </select>
                {param.kind === 'number' && (
                  <input
                    className="field-input component-param-default"
                    type="number"
                    value={Number(param.defaultValue) || 0}
                    aria-label={`参数 ${param.id} 默认值`}
                    onFocus={beginEdit}
                    onBlur={endEdit}
                    onChange={(event) =>
                      updateComponentParam(component.id, param.id, {
                        defaultValue: Number(event.target.value),
                      })
                    }
                  />
                )}
                {param.kind === 'text' && (
                  <input
                    className="field-input component-param-default"
                    value={typeof param.defaultValue === 'string' ? param.defaultValue : ''}
                    aria-label={`参数 ${param.id} 默认值`}
                    onFocus={beginEdit}
                    onBlur={endEdit}
                    onChange={(event) =>
                      updateComponentParam(component.id, param.id, {
                        defaultValue: event.target.value,
                      })
                    }
                  />
                )}
                {param.kind === 'boolean' && (
                  <label className="field-checkbox component-param-default">
                    <input
                      type="checkbox"
                      checked={param.defaultValue === true}
                      aria-label={`参数 ${param.id} 默认值`}
                      onChange={(event) =>
                        updateComponentParam(component.id, param.id, {
                          defaultValue: event.target.checked,
                        })
                      }
                    />
                    <span>{param.defaultValue === true ? '真' : '假'}</span>
                  </label>
                )}
                {(param.kind === 'json' || param.kind === 'select') && (
                  <input
                    className="field-input component-param-default"
                    defaultValue={JSON.stringify(param.defaultValue ?? null)}
                    aria-label={`参数 ${param.id} 默认值`}
                    onFocus={beginEdit}
                    onBlur={(event) => {
                      endEdit()
                      try {
                        updateComponentParam(component.id, param.id, {
                          defaultValue: JSON.parse(event.target.value),
                        })
                      } catch {
                        pushNotice(`参数「${param.label}」的默认值不是合法 JSON`, 'warning')
                      }
                    }}
                  />
                )}
                <button
                  className="icon-btn"
                  type="button"
                  aria-label={`删除参数 ${param.id}`}
                  onClick={() => removeComponentParam(component.id, param.id)}
                >
                  ✕
                </button>
              </div>
            ))}
          </div>
        </section>

        <Workspace className="component-editor-workspace" />
      </div>
    </div>
  )
}
