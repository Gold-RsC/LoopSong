const channels = ['ch1 r', 'ch2 y', 'ch3 u']

export default function ScopePanel() {
  return (
    <section className="scope-panel" aria-label="示波器">
      <header className="scope-header">
        <div className="scope-heading">
          <h2>示波器</h2>
          <span className="badge">M2 启用</span>
        </div>
        <div className="scope-channels" aria-label="通道（示意）">
          {channels.map((channel, index) => (
            <span className="channel-chip" key={channel}>
              <span className={`channel-dot channel-${index + 1}`} aria-hidden="true" />
              {channel}
            </span>
          ))}
        </div>
        <div className="scope-actions">
          <span className="muted">时间窗 20 ms</span>
          <button className="btn btn-small" type="button" disabled>
            暂停
          </button>
          <button className="btn btn-small" type="button" disabled>
            导出 CSV
          </button>
        </div>
      </header>
      <div className="scope-plot">
        <div className="scope-empty">运行仿真后在此显示波形（M2 实现）</div>
      </div>
    </section>
  )
}
