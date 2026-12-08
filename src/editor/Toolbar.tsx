import { useState } from 'react'
import {
  isProjectLoaded,
  loadEngineProject,
  pauseEngine,
  resetEngine,
  startEngine,
  stepEngine,
} from '../engine/client'
import { useEngineStore } from '../store/engineStore'
import { useProjectStore } from '../store/projectStore'
import { useThemeStore } from '../store/themeStore'
import { useUiStore } from '../store/uiStore'

interface ToolbarProps {
  onSave: () => void
  onLoad: () => void
  onLoadExample: () => void
  onOpenSettings: () => void
  onOpenDiagnostics: () => void
  onOpenAbout: () => void
}

export default function Toolbar({
  onSave,
  onLoad,
  onLoadExample,
  onOpenSettings,
  onOpenDiagnostics,
  onOpenAbout,
}: ToolbarProps) {
  const status = useEngineStore((state) => state.status)
  const issues = useEngineStore((state) => state.issues)
  const project = useProjectStore((state) => state.project)
  const canUndo = useProjectStore((state) => state.past.length > 0)
  const canRedo = useProjectStore((state) => state.future.length > 0)
  const undo = useProjectStore((state) => state.undo)
  const redo = useProjectStore((state) => state.redo)
  const pushNotice = useUiStore((state) => state.pushNotice)
  const theme = useThemeStore((state) => state.theme)
  const toggleTheme = useThemeStore((state) => state.toggleTheme)
  const [busy, setBusy] = useState(false)

  const running = status.running
  const errorCount = issues.filter((issue) => issue.severity === 'error').length
  const warningCount = issues.length - errorCount

  const statusLabel = status.error
    ? '错误'
    : running
      ? '运行中'
      : status.compiled
        ? '已暂停'
        : '草稿'

  const ensureLoaded = async (): Promise<boolean> => {
    const current = useProjectStore.getState().project
    if (isProjectLoaded(current) && useEngineStore.getState().status.compiled) {
      return true
    }
    const result = await loadEngineProject(current)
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
        <div>
          <h1>控制系统仿真器</h1>
          <span className="brand-sub">Control Simulator · v{__APP_VERSION__}</span>
        </div>
      </div>

      <div className="transport" role="group" aria-label="运行控制">
        <button
          className="btn"
          type="button"
          onClick={() => void handleStart()}
          disabled={running || busy}
          title="开始 / 继续（Space）"
        >
          <span aria-hidden="true">▶</span>
          开始
        </button>
        <button
          className="btn"
          type="button"
          onClick={() => void pauseEngine()}
          disabled={!running}
          title="暂停（Space）"
        >
          <span aria-hidden="true">⏸</span>
          暂停
        </button>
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
        <span className="transport-divider" aria-hidden="true" />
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

      <div className="run-status">
        <span
          className={`status-chip status-${status.error ? 'error' : running ? 'running' : 'idle'}`}
        >
          <span className="status-dot" aria-hidden="true" />
          {statusLabel}
        </span>
        {issues.length > 0 && (
          <button className="status-chip status-issues" type="button" onClick={onOpenDiagnostics}>
            问题 {issues.length}
            {errorCount > 0 ? `（错误 ${errorCount}）` : `（警告 ${warningCount}）`}
          </button>
        )}
        <span className="status-metric status-project" title={project.meta.name}>
          {project.meta.name}
        </span>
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

      <div className="toolbar-actions">
        <button className="btn" type="button" onClick={onSave} title="导出工程 JSON（Ctrl+S）">
          保存
        </button>
        <button className="btn" type="button" onClick={onLoad} title="加载工程 JSON（Ctrl+O）">
          加载
        </button>
        <button className="btn" type="button" onClick={onLoadExample} title="载入 VCM 闭环示例">
          示例
        </button>
        <button className="btn" type="button" onClick={onOpenSettings} title="工程设置与 tickRate">
          设置
        </button>
        <button
          className="btn btn-icon theme-toggle"
          type="button"
          onClick={toggleTheme}
          title={theme === 'dark' ? '切换到亮色主题' : '切换到暗色主题'}
          aria-label={theme === 'dark' ? '切换到亮色主题' : '切换到暗色主题'}
        >
          {theme === 'dark' ? '☀' : '☾'}
        </button>
        <button className="btn btn-primary" type="button" onClick={onOpenAbout}>
          关于 / 致谢
        </button>
      </div>
    </header>
  )
}
