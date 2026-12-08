interface ToolbarProps {
  onOpenAbout: () => void
}

const transportButtons = [
  { label: '开始', icon: '▶', title: '开始仿真（M2 引擎接入后启用）' },
  { label: '暂停', icon: '⏸', title: '暂停仿真（M2 引擎接入后启用）' },
  { label: '单步', icon: '⏭', title: '单步执行 1 tick（M2 引擎接入后启用）' },
  { label: '复位', icon: '⟲', title: '复位仿真状态（M2 引擎接入后启用）' },
]

const fileButtons = [
  { label: '保存', title: '保存工程 JSON（M1 实现）' },
  { label: '加载', title: '加载工程 JSON（M1 实现）' },
]

export default function Toolbar({ onOpenAbout }: ToolbarProps) {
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
      </div>

      <div className="run-status">
        <span className="status-chip">
          <span className="status-dot" aria-hidden="true" />
          空闲
        </span>
        <span className="status-metric">
          tick <b>0</b>
        </span>
        <span className="status-metric">
          仿真时间 <b>0.0000 s</b>
        </span>
        <span className="status-metric">
          <b>20 000</b> tick/s
        </span>
        <span className="status-metric">
          模式 <b>实时</b>
        </span>
      </div>

      <div className="toolbar-actions">
        {fileButtons.map((button) => (
          <button key={button.label} className="btn" type="button" disabled title={button.title}>
            {button.label}
          </button>
        ))}
        <button className="btn btn-primary" type="button" onClick={onOpenAbout}>
          关于 / 致谢
        </button>
      </div>
    </header>
  )
}
