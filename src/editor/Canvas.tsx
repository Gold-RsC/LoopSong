export default function Canvas() {
  return (
    <section className="canvas" aria-label="画布">
      <div className="canvas-empty">
        <div className="canvas-empty-graphic" aria-hidden="true">
          <span className="node-node" />
          <span className="node-link" />
          <span className="node-node" />
        </div>
        <h2>空白画布</h2>
        <p>从左侧元件库拖入元件并连线，搭建控制回路（M1 实现）</p>
        <span className="badge">M0 · 画布骨架</span>
      </div>
      <div className="canvas-statusbar">
        <span>缩放 100%</span>
        <span>元件 0 · 连线 0</span>
      </div>
    </section>
  )
}
