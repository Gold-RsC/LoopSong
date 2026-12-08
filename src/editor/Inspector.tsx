export default function Inspector() {
  return (
    <aside className="panel inspector" aria-label="属性面板">
      <header className="panel-header">
        <h2>属性</h2>
      </header>

      <div className="inspector-empty">
        <div className="empty-icon" aria-hidden="true">
          ⚙
        </div>
        <p className="empty-title">未选中元件</p>
        <p className="empty-desc">单击画布中的元件，在此查看名称、参数与触发设置（M1 实现）</p>
      </div>

      <div className="inspector-sections" aria-hidden="true">
        <div className="inspector-section">
          <span>基本</span>
          <div className="skeleton-row">
            <span className="skeleton-label" />
            <span className="skeleton-input" />
          </div>
          <div className="skeleton-row">
            <span className="skeleton-label" />
            <span className="skeleton-input" />
          </div>
        </div>
        <div className="inspector-section">
          <span>触发</span>
          <div className="skeleton-row">
            <span className="skeleton-label" />
            <span className="skeleton-input" />
          </div>
          <div className="skeleton-row">
            <span className="skeleton-label" />
            <span className="skeleton-input" />
          </div>
        </div>
      </div>
    </aside>
  )
}
