import { useState } from 'react'
import {
  pauseEngine,
  resetEngine,
  startEngine,
  stepEngine,
  syncEngineProject,
} from '../engine/client'
import { useEngineStore } from '../store/engineStore'
import { useProjectStore } from '../store/projectStore'
import { useUiStore } from '../store/uiStore'
import ToolbarMenu from './ToolbarMenu'

interface ToolbarProps {
  onSave: () => void
  onLoad: () => void
  onOpenSettings: () => void
  onOpenSystemSettings: () => void
  onOpenDiagnostics: () => void
  onOpenExamples: () => void
}

export default function Toolbar({
  onSave,
  onLoad,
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
  const pushNotice = useUiStore((state) => state.pushNotice)
  const [busy, setBusy] = useState(false)

  const running = status.running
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
          title={`${project.meta.name}（打开工程设置）`}
        >
          {project.meta.name}
        </button>

        <span className="toolbar-divider" aria-hidden="true" />

        <ToolbarMenu
          label="文件"
          items={[
            { key: 'save', label: '保存工程 JSON', shortcut: 'Ctrl+S', onSelect: onSave },
            { key: 'load', label: '加载工程 JSON', shortcut: 'Ctrl+O', onSelect: onLoad },
            {
              key: 'examples',
              label: '打开示例库',
              separatorBefore: true,
              onSelect: onOpenExamples,
            },
          ]}
        />
        <ToolbarMenu
          label="设置"
          items={[
            { key: 'settings', label: '工程设置', onSelect: onOpenSettings },
            { key: 'system-settings', label: '系统设置', onSelect: onOpenSystemSettings },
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

        <button
          className="btn btn-icon toolbar-layout-btn"
          type="button"
          onClick={autoLayout}
          disabled={running || project.blocks.length === 0}
          title="自动布局（Ctrl+Shift+L）"
          aria-label="自动布局"
          data-testid="auto-layout"
        >
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
            <rect x="1.5" y="2.5" width="4.5" height="3.5" rx="0.9" />
            <rect x="10" y="10" width="4.5" height="3.5" rx="0.9" />
            <path d="M6 4.25h4.5v5.75" fill="none" />
          </svg>
        </button>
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
