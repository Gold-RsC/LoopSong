import { useState } from 'react'
import {
  debugStepEngine,
  pauseEngine,
  resetEngine,
  startEngine,
  stepEngine,
  syncEngineProject,
} from '../engine/client'
import { useEngineStore } from '../store/engineStore'
import { useFileStore, type FileSaveStatus } from '../store/fileStore'
import { useProjectStore } from '../store/projectStore'
import { useTutorialStore } from '../store/tutorialStore'
import { detectLayoutPreset, useLayoutStore, type LayoutPreset } from '../store/layoutStore'
import { useUiStore } from '../store/uiStore'
import { isFlatModeEnabled } from '../schema/project'
import { COMPONENT_BLOCK_TYPE } from '../components/definitions'
import { resolveScopedBlock } from './scopedGraph'
import ToolbarMenu, { type ToolbarMenuItem } from './ToolbarMenu'

interface ToolbarProps {
  dirty: boolean
  saveStatus: FileSaveStatus
  onSave: () => void
  onSaveAs: () => void
  onLoad: () => void
  onNew: () => void
  onExportReport: () => void
  onExportLibrary: () => void
  onOpenRecent: (id: string) => void
  onOpenDraftRecovery: () => void
  onClearRecent: () => void
  onOpenSettings: () => void
  onOpenSystemSettings: () => void
  onOpenDiagnostics: () => void
  onOpenExamples: () => void
}

export default function Toolbar({
  dirty,
  saveStatus,
  onSave,
  onSaveAs,
  onLoad,
  onNew,
  onExportReport,
  onExportLibrary,
  onOpenRecent,
  onOpenDraftRecovery,
  onClearRecent,
  onOpenSettings,
  onOpenSystemSettings,
  onOpenDiagnostics,
  onOpenExamples,
}: ToolbarProps) {
  const status = useEngineStore((state) => state.status)
  const issues = useEngineStore((state) => state.issues)
  const project = useProjectStore((state) => state.project)
  const canUndo = useProjectStore((state) => state.past.length > 0)
  const canRedo = useProjectStore((state) => state.future.length > 0)
  const undo = useProjectStore((state) => state.undo)
  const redo = useProjectStore((state) => state.redo)
  const autoLayout = useProjectStore((state) => state.autoLayout)
  const autoLayoutAll = useProjectStore((state) => state.autoLayoutAll)
  const selectedBlockIds = useProjectStore((state) => state.selectedBlockIds)
  const editStack = useProjectStore((state) => state.editStack)
  const pushNotice = useUiStore((state) => state.pushNotice)
  const openTutorial = useTutorialStore((state) => state.openTutorial)
  const fileName = useFileStore((state) => state.fileName)
  const lastSavedAt = useFileStore((state) => state.lastSavedAt)
  const projectSource = useFileStore((state) => state.source)
  const saveError = useFileStore((state) => state.errorMessage)
  const recentProjects = useFileStore((state) => state.recent)
  const activeDraft = useFileStore((state) => state.activeDraft)
  const backups = useFileStore((state) => state.backups)
  const [busy, setBusy] = useState(false)
  const libraryCollapsed = useLayoutStore((state) => state.libraryCollapsed)
  const inspectorCollapsed = useLayoutStore((state) => state.inspectorCollapsed)
  const scopeCollapsed = useLayoutStore((state) => state.scopeCollapsed)
  const applyLayoutPreset = useLayoutStore((state) => state.applyLayoutPreset)

  const running = status.running
  const flatMode = isFlatModeEnabled(project)
  const selectedComponentBlockId = selectedBlockIds.length === 1 ? selectedBlockIds[0] : null
  const selectedIsComponent = Boolean(
    selectedComponentBlockId &&
      resolveScopedBlock(project, editStack, selectedComponentBlockId)?.block.type ===
        COMPONENT_BLOCK_TYPE,
  )
  const runtimeIssue = status.errorIssue
  const totalIssueCount = issues.length + (runtimeIssue ? 1 : 0)
  const errorCount =
    issues.filter((issue) => issue.severity === 'error').length + (runtimeIssue ? 1 : 0)
  const warningCount = totalIssueCount - errorCount

  const statusLabel = status.error
    ? '错误'
    : running
      ? '运行中'
      : status.compiled
        ? '已暂停'
        : '草稿'

  const ensureLoaded = async (): Promise<boolean> => {
    const current = useProjectStore.getState().project
    const result = await syncEngineProject(current)
    if (!result.ok) {
      const message =
        result.issues.find((issue) => issue.severity === 'error')?.message ?? '工程编译失败'
      pushNotice(message, 'error')
      return false
    }
    return true
  }

  const handleStart = async () => {
    setBusy(true)
    try {
      if (!(await ensureLoaded())) {
        return
      }
      const result = await startEngine()
      if (!result.ok) {
        pushNotice(result.error ?? '启动仿真失败', 'error')
      }
    } finally {
      setBusy(false)
    }
  }

  const handleStep = async () => {
    setBusy(true)
    try {
      if (await ensureLoaded()) {
        await stepEngine(1)
      }
    } finally {
      setBusy(false)
    }
  }

  const handleDebugStep = async () => {
    setBusy(true)
    try {
      if (await ensureLoaded()) {
        await debugStepEngine()
      }
    } finally {
      setBusy(false)
    }
  }

  const handleReset = async () => {
    setBusy(true)
    try {
      if (await ensureLoaded()) {
        await resetEngine()
      }
    } finally {
      setBusy(false)
    }
  }

  const savedTimeLabel = lastSavedAt
    ? new Date(lastSavedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : null
  const saveStateTitle =
    saveStatus === 'saving'
      ? '保存中…'
      : saveStatus === 'error'
        ? `保存失败${saveError ? `：${saveError}` : ''}`
        : dirty
          ? '有未保存修改'
          : fileName
            ? `已保存到 ${fileName}${savedTimeLabel ? ` · ${savedTimeLabel}` : ''}`
            : projectSource === 'example'
              ? '示例工程（尚未保存为文件）'
              : projectSource === 'tutorial'
                ? '教程演示工程'
                : '新建工程'

  const recentTimeLabel = (timestamp: number): string =>
    new Date(timestamp).toLocaleString([], {
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    })

  const fileMenuItems: ToolbarMenuItem[] = [
    { key: 'new', label: '新建工程', onSelect: onNew },
    { key: 'load', label: '打开工程…', shortcut: 'Ctrl+O', onSelect: onLoad },
  ]
  if (recentProjects.length > 0) {
    fileMenuItems.push({
      key: 'recent',
      label: '最近工程',
      children: [
        ...recentProjects.slice(0, 8).map((entry) => ({
          key: `recent-${entry.id}`,
          label: `${entry.name} · ${recentTimeLabel(entry.lastOpenedAt)}`,
          onSelect: () => onOpenRecent(entry.id),
        })),
        {
          key: 'recent-clear',
          label: '清除最近记录',
          separatorBefore: true,
          onSelect: onClearRecent,
        },
      ],
    })
  }
  if (activeDraft || backups.length > 0) {
    fileMenuItems.push({
      key: 'draft-recovery',
      label: '恢复草稿与备份…',
      onSelect: onOpenDraftRecovery,
    })
  }
  fileMenuItems.push(
    {
      key: 'save',
      label: '保存',
      shortcut: 'Ctrl+S',
      separatorBefore: true,
      disabled: saveStatus === 'saving',
      onSelect: onSave,
    },
    {
      key: 'save-as',
      label: '另存为…',
      shortcut: 'Ctrl+Shift+S',
      disabled: saveStatus === 'saving',
      onSelect: onSaveAs,
    },
    {
      key: 'report',
      label: '导出工程报告 (Markdown)',
      separatorBefore: true,
      onSelect: onExportReport,
    },
    {
      key: 'export-library',
      label: '导出组件与函数库…',
      onSelect: onExportLibrary,
    },
    {
      key: 'examples',
      label: '打开示例库',
      separatorBefore: true,
      onSelect: onOpenExamples,
    },
  )

  const activeLayoutPreset = detectLayoutPreset({
    libraryCollapsed,
    inspectorCollapsed,
    scopeCollapsed,
  })
  const layoutPresets: Array<{
    id: LayoutPreset
    label: string
    title: string
  }> = [
    {
      id: 'edit',
      label: '编辑模式',
      title: '编辑模式：展开库与属性面板，收起示波器',
    },
    {
      id: 'debug',
      label: '调试模式',
      title: '调试模式：展开属性与示波器，收起库面板',
    },
    {
      id: 'canvas',
      label: '专注画布',
      title: '专注画布：收起两侧面板与示波器',
    },
  ]

  return (
    <header className="toolbar">
      <div className="toolbar-left">
        <div className="brand">
          <svg className="brand-mark" viewBox="0 0 28 28" aria-hidden="true">
            <defs>
              <linearGradient id="brand-gradient" x1="0" y1="0" x2="1" y2="1">
                <stop stopColor="#4ea8ff" />
                <stop offset="1" stopColor="#7ee2b8" />
              </linearGradient>
            </defs>
            <rect width="28" height="28" rx="7" fill="url(#brand-gradient)" />
            <path
              d="M5 15 C 8 9, 11 9, 14 15 S 20 21, 23 15"
              stroke="#0d1117"
              strokeWidth="2"
              fill="none"
              strokeLinecap="round"
            />
          </svg>
          <div className="brand-copy">
            <h1>LoopSong</h1>
            <span className="brand-version">v{__APP_VERSION__}</span>
          </div>
        </div>

        <button
          className="toolbar-project"
          type="button"
          onClick={onOpenSettings}
          title={`${project.meta.name} · ${saveStateTitle}（打开工程设置）`}
        >
          <span className="toolbar-project-name">{project.meta.name}</span>
          {dirty && (
            <span
              className="toolbar-project-dirty"
              role="status"
              aria-label="有未保存修改"
              title="有未保存修改"
            />
          )}
        </button>

        <span className="toolbar-divider" aria-hidden="true" />

        <ToolbarMenu label="文件" items={fileMenuItems} />
        <ToolbarMenu
          label="设置"
          items={[
            { key: 'settings', label: '工程设置', onSelect: onOpenSettings },
            { key: 'system-settings', label: '系统设置', onSelect: onOpenSystemSettings },
            {
              key: 'tutorial',
              label: '新手教程',
              separatorBefore: true,
              onSelect: openTutorial,
            },
          ]}
        />

        <span className="toolbar-divider" aria-hidden="true" />

        <div className="toolbar-history" role="group" aria-label="撤销重做">
          <button
            className="btn btn-icon"
            type="button"
            onClick={undo}
            disabled={!canUndo || running}
            title="撤销（Ctrl+Z）"
            aria-label="撤销"
          >
            ↶
          </button>
          <button
            className="btn btn-icon"
            type="button"
            onClick={redo}
            disabled={!canRedo || running}
            title="重做（Ctrl+Shift+Z）"
            aria-label="重做"
          >
            ↷
          </button>
        </div>

        {flatMode ? (
          <>
            <button
              className="btn btn-icon toolbar-layout-btn"
              type="button"
              onClick={autoLayoutAll}
              disabled={running || project.blocks.length === 0}
              title="全体自动布局（Ctrl+Shift+L）：从各组件内部到最外层递归排布"
              aria-label="全体自动布局"
              data-testid="auto-layout-all"
            >
              <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
                <rect x="1" y="1.5" width="4" height="3" rx="0.8" />
                <rect x="10.5" y="1.5" width="4" height="3" rx="0.8" />
                <rect x="1" y="10" width="4" height="3" rx="0.8" />
                <rect x="10.5" y="10" width="4" height="3" rx="0.8" />
                <path d="M5.5 3h4.5M3 5v4.5M12.5 5v4.5M5.5 11.5h4.5" fill="none" />
              </svg>
            </button>
            <button
              className="btn btn-icon toolbar-layout-btn"
              type="button"
              onClick={autoLayout}
              disabled={running || !selectedIsComponent}
              title="选中自动布局：仅排布选中的单个组件内部（需先选中组件实例）"
              aria-label="选中自动布局"
              data-testid="auto-layout-selected"
            >
              <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
                <rect x="3.5" y="3.5" width="9" height="9" rx="1.5" strokeDasharray="2 1.5" />
                <rect x="6" y="6" width="4" height="4" rx="0.8" />
              </svg>
            </button>
          </>
        ) : (
          <button
            className="btn btn-icon toolbar-layout-btn"
            type="button"
            onClick={autoLayout}
            disabled={running || project.blocks.length === 0}
            title="自动布局（Ctrl+Shift+L）：选中组件时仅排布该组件内部"
            aria-label="自动布局"
            data-testid="auto-layout"
          >
            <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
              <rect x="1.5" y="2.5" width="4.5" height="3.5" rx="0.9" />
              <rect x="10" y="10" width="4.5" height="3.5" rx="0.9" />
              <path d="M6 4.25h4.5v5.75" fill="none" />
            </svg>
          </button>
        )}

        <span className="toolbar-divider" aria-hidden="true" />

        <div className="layout-preset-group" role="group" aria-label="布局预设">
          {layoutPresets.map((preset) => (
            <button
              key={preset.id}
              type="button"
              className={`layout-preset-btn${activeLayoutPreset === preset.id ? ' is-active' : ''}`}
              aria-pressed={activeLayoutPreset === preset.id}
              aria-label={preset.label}
              title={preset.title}
              onClick={() => applyLayoutPreset(preset.id)}
            >
              {preset.label}
            </button>
          ))}
        </div>
      </div>

      <div className="toolbar-right">
        <div className="run-status" aria-label="运行状态">
          {status.error ? (
            <button
              className="status-chip status-error"
              type="button"
              onClick={onOpenDiagnostics}
              title={status.error}
              aria-label={`仿真错误：${status.error}。打开诊断`}
            >
              <span className="status-dot" aria-hidden="true" />
              错误
            </button>
          ) : (
            <span className={`status-chip status-${running ? 'running' : 'idle'}`}>
              <span className="status-dot" aria-hidden="true" />
              {statusLabel}
            </span>
          )}
          {totalIssueCount > 0 && (
            <button className="status-chip status-issues" type="button" onClick={onOpenDiagnostics}>
              问题 {totalIssueCount}
              {errorCount > 0 ? `（错误 ${errorCount}）` : `（警告 ${warningCount}）`}
            </button>
          )}
          <span className="status-metric">
            tick <b>{status.tick.toLocaleString('zh-CN')}</b>
          </span>
          <span className="status-metric status-time">
            时间 <b>{status.time.toFixed(4)} s</b>
          </span>
          <span className="status-metric">
            <b>{project.global.tickRate.toLocaleString('zh-CN')}</b> tick/s
          </span>
          <span className="status-metric status-mode">
            模式 <b>{project.global.mode === 'realtime' ? '实时' : '尽快'}</b>
          </span>
          {running && (
            <span className="status-metric">
              <b>{Math.round(status.tps).toLocaleString('zh-CN')}</b> tps
            </span>
          )}
          {status.overrunTicks > 0 && (
            <span className="status-metric status-warn" title="实时模式落后于目标 tick">
              overrun {status.overrunTicks.toLocaleString('zh-CN')} tick
            </span>
          )}
        </div>

        <div className="transport" role="group" aria-label="运行控制">
          <div className="transport-group transport-primary-group">
            <button
              className="btn btn-primary transport-toggle"
              type="button"
              onClick={() => {
                if (running) {
                  void pauseEngine()
                } else {
                  void handleStart()
                }
              }}
              disabled={busy}
              title={running ? '暂停（Space）' : '开始 / 继续（Space）'}
            >
              <span aria-hidden="true">{running ? '⏸' : '▶'}</span>
              {running ? '暂停' : '开始'}
            </button>
          </div>
          <span className="transport-divider" aria-hidden="true" />
          <div className="transport-group transport-secondary-group">
            <button
              className="btn"
              type="button"
              onClick={() => void handleStep()}
              disabled={running || busy}
              title="单步执行 1 tick（S）"
            >
              <span aria-hidden="true">⏭</span>
              单步
            </button>
            <button
              className="btn debug-step-btn"
              type="button"
              onClick={() => void handleDebugStep()}
              disabled={running || busy}
              title="调试单步：按拓扑序执行当前 tick 内的下一个元件（Shift+S）"
            >
              <span aria-hidden="true">⏯</span>
              调试单步
            </button>
            <button
              className="btn"
              type="button"
              onClick={() => void handleReset()}
              disabled={busy}
              title="复位仿真状态（R）"
            >
              <span aria-hidden="true">⟲</span>
              复位
            </button>
          </div>
        </div>
      </div>
    </header>
  )
}
