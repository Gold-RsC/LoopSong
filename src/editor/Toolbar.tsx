import { useEngineStore } from '../store/engineStore'
import { useProjectStore } from '../store/projectStore'

interface ToolbarProps {
  onSave: () => void
  onLoad: () => void
  onLoadExample: () => void
  onOpenSettings: () => void
  onOpenAbout: () => void
}

const transportButtons = [
  { label: '开始', icon: '▶', title: '开始仿真（M2 引擎接入后启用）' },
  { label: '暂停', icon: '⏸', title: '暂停仿真（M2 引擎接入后启用）' },
  { label: '单步', icon: '⏭', title: '单步执行 1 tick（M2 引擎接入后启用）' },
  { label: '复位', icon: '⟲', title: '复位仿真状态（M2 引擎接入后启用）' },
]

export default function Toolbar({
  onSave,
  onLoad,
  onLoadExample,
  onOpenSettings,
  onOpenAbout,
}: ToolbarProps) {
  const status = useEngineStore((state) => state.status)
  const project = useProjectStore((state) => state.project)
  const canUndo = useProjectStore((state) => state.past.length > 0)
  const canRedo = useProjectStore((state) => state.future.length > 0)
  const undo = useProjectStore((state) => state.undo)
  const redo = useProjectStore((state) => state.redo)
  const running = status.running

  const statusLabel = status.error
    ? '错误'
    : running
      ? '运行中'
      : status.compiled
        ? '已暂停'
        : '草稿'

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
        {transportButtons.map((button) => (
          <button key={button.label} className="btn" type="button" disabled title={button.title}>
            <span aria-hidden="true">{button.icon}</span>
            {button.label}
          </button>
        ))}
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
        <span className="status-metric" title={project.meta.name}>
          {project.meta.name}
        </span>
        <span className="status-metric">
          tick <b>{status.tick.toLocaleString('zh-CN')}</b>
        </span>
        <span className="status-metric">
          时间 <b>{status.time.toFixed(4)} s</b>
        </span>
        <span className="status-metric">
          <b>{project.global.tickRate.toLocaleString('zh-CN')}</b> tick/s
        </span>
        <span className="status-metric">
          模式 <b>{project.global.mode === 'realtime' ? '实时' : '尽快'}</b>
        </span>
        {running && (
          <span className="status-metric">
            <b>{Math.round(status.tps).toLocaleString('zh-CN')}</b> tps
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
        <button className="btn btn-primary" type="button" onClick={onOpenAbout}>
          关于 / 致谢
        </button>
      </div>
    </header>
  )
}
