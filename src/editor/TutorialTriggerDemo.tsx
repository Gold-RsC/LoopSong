import { useState } from 'react'

/**
 * 新手教程中的交互式迷你演示：
 * - 三个流层可独立显示 / 隐藏（白：数据、绿：bool、洋红：触发）；
 * - 切换触发高低，直接观察 A → B 的作用域传递、冻结保持与 __done 变化。
 */
export default function TutorialTriggerDemo() {
  const [showData, setShowData] = useState(true)
  const [showBool, setShowBool] = useState(true)
  const [showTrigger, setShowTrigger] = useState(true)
  const [triggerHigh, setTriggerHigh] = useState(true)

  const doneValue = triggerHigh ? 1 : 0
  const valueA = triggerHigh ? 'y = 6' : 'y = 6（保持）'
  const valueB = triggerHigh ? 'y = 12' : 'y = 12（保持）'
  const svgClass = [
    'tutorial-demo-svg',
    showData ? '' : 'hide-data',
    showBool ? '' : 'hide-bool',
    showTrigger ? '' : 'hide-trigger',
    triggerHigh ? 'is-active' : 'is-frozen',
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <div className="tutorial-trigger-demo" data-testid="tutorial-trigger-demo">
      <div className="tutorial-demo-toolbar">
        <div className="tutorial-layer-toggles" role="group" aria-label="演示流图层">
          <button
            type="button"
            className={`tutorial-layer-chip tutorial-layer-chip-data${showData ? ' is-on' : ''}`}
            aria-pressed={showData}
            onClick={() => setShowData((value) => !value)}
          >
            <span className="tutorial-layer-swatch is-data" aria-hidden="true" />
            数据流层
          </button>
          <button
            type="button"
            className={`tutorial-layer-chip tutorial-layer-chip-bool${showBool ? ' is-on' : ''}`}
            aria-pressed={showBool}
            onClick={() => setShowBool((value) => !value)}
          >
            <span className="tutorial-layer-swatch is-bool" aria-hidden="true" />
            bool层
          </button>
          <button
            type="button"
            className={`tutorial-layer-chip tutorial-layer-chip-trigger${showTrigger ? ' is-on' : ''}`}
            aria-pressed={showTrigger}
            onClick={() => setShowTrigger((value) => !value)}
          >
            <span className="tutorial-layer-swatch is-trigger" aria-hidden="true" />
            触发流层
          </button>
        </div>
        <button
          type="button"
          className={`tutorial-trigger-switch${triggerHigh ? ' is-high' : ''}`}
          aria-pressed={triggerHigh}
          data-testid="tutorial-trigger-switch"
          title="点击切换触发高低，观察执行、冻结与 __done"
          onClick={() => setTriggerHigh((value) => !value)}
        >
          <span className="tutorial-trigger-indicator" aria-hidden="true" />
          {triggerHigh ? '触发：高 · 执行' : '触发：低 · 冻结'}
        </button>
      </div>

      <svg
        className={svgClass}
        viewBox="0 0 360 184"
        role="img"
        aria-label="触发作用域演示：电平触发经 __trigger 驱动 A，A 的 __done 再触发 B；数据从数据源经 A 到 B，bool 标志驱动电平触发。"
      >
        <defs>
          <marker
            id="tutorial-demo-arrow-trigger"
            viewBox="0 0 10 10"
            refX="8"
            refY="5"
            markerWidth="5"
            markerHeight="5"
            orient="auto-start-reverse"
          >
            <path d="M1 1 L9 5 L1 9 Z" className="demo-arrow-trigger" />
          </marker>
          <marker
            id="tutorial-demo-arrow-bool"
            viewBox="0 0 10 10"
            refX="8"
            refY="5"
            markerWidth="5"
            markerHeight="5"
            orient="auto-start-reverse"
          >
            <path d="M1 1 L9 5 L1 9 Z" className="demo-arrow-bool" />
          </marker>
          <marker
            id="tutorial-demo-arrow-data"
            viewBox="0 0 10 10"
            refX="8"
            refY="5"
            markerWidth="5"
            markerHeight="5"
            orient="auto-start-reverse"
          >
            <path d="M1 1 L9 5 L1 9 Z" className="demo-arrow-data" />
          </marker>
        </defs>

        {/* 触发作用域范围（仅触发流层显示） */}
        <g className="demo-layer-trigger">
          <rect className="demo-scope-ring" x="42" y="64" width="280" height="112" rx="14" />
          <text className="demo-scope-label" x="48" y="75">
            触发作用域
          </text>
        </g>

        {/* bool 标志 → 电平触发 */}
        <g className="demo-layer-bool">
          <rect className="demo-bool-pill" x="4" y="11" width="58" height="22" rx="11" />
          <text className="demo-bool-text" x="33" y="26" textAnchor="middle">
            bool = 1
          </text>
          <path
            d="M62 22 H74"
            className="demo-line demo-line-bool"
            markerEnd="url(#tutorial-demo-arrow-bool)"
          />
        </g>

        {/* 电平触发源 */}
        <g className="demo-layer-trigger">
          <rect className="demo-trigger-source" x="74" y="8" width="100" height="28" rx="7" />
          <text className="demo-trigger-source-text" x="124" y="26" textAnchor="middle">
            电平触发 triggerOut
          </text>
          <rect className="demo-port demo-port-trigger" x="70" y="18" width="8" height="8" />
          <rect className="demo-port demo-port-trigger" x="120" y="32" width="8" height="8" />
        </g>

        {/* 数据源 */}
        <g className="demo-layer-data">
          <rect className="demo-data-pill" x="4" y="148" width="44" height="22" rx="6" />
          <text className="demo-data-text" x="26" y="163" textAnchor="middle">
            数据 2
          </text>
        </g>

        {/* A → B 的数据线：白色数据流 */}
        <g className="demo-layer-data">
          <path
            d="M150 130 H212"
            className="demo-line demo-line-data demo-data-active"
            markerEnd="url(#tutorial-demo-arrow-data)"
          />
        </g>

        {/* A.__done → B.__trigger：洋红触发流 */}
        <g className="demo-layer-trigger">
          <path
            d="M150 104 H184 V116 H212"
            className="demo-line demo-line-trigger demo-flow-trigger"
            markerEnd="url(#tutorial-demo-arrow-trigger)"
          />
        </g>

        {/* 节点 A 与 B */}
        <g className={`demo-node demo-layer-node${triggerHigh ? '' : ' is-frozen'}`}>
          <rect className="demo-node-box" x="56" y="78" width="94" height="66" rx="9" />
          <text className="demo-node-title" x="103" y="96" textAnchor="middle">
            A · 增益 ×3
          </text>
          <text className="demo-node-value" x="103" y="116" textAnchor="middle">
            {valueA}
          </text>
          {/* A 的触发输入 / 数据输入 */}
          <g className="demo-layer-trigger">
            <rect
              className="demo-port demo-port-trigger"
              x="120"
              y="74"
              width="8"
              height="8"
              transform="rotate(45 124 78)"
            />
          </g>
          <g className="demo-layer-data">
            <rect className="demo-port demo-port-data" x="52" y="126" width="8" height="8" />
          </g>
          {/* A 的 __done / y 输出 */}
          <g className="demo-layer-trigger">
            <rect
              className="demo-port demo-port-trigger"
              x="146"
              y="100"
              width="8"
              height="8"
              transform="rotate(45 150 104)"
            />
          </g>
          <g className="demo-layer-data">
            <rect className="demo-port demo-port-data" x="146" y="126" width="8" height="8" />
          </g>
        </g>

        <g className={`demo-node demo-layer-node${triggerHigh ? '' : ' is-frozen'}`}>
          <rect className="demo-node-box" x="212" y="78" width="94" height="66" rx="9" />
          <text className="demo-node-title" x="259" y="96" textAnchor="middle">
            B · 增益 ×2
          </text>
          <text className="demo-node-value" x="259" y="116" textAnchor="middle">
            {valueB}
          </text>
          {/* B 的触发输入 / 数据输入 */}
          <g className="demo-layer-trigger">
            <rect
              className="demo-port demo-port-trigger"
              x="208"
              y="112"
              width="8"
              height="8"
              transform="rotate(45 212 116)"
            />
          </g>
          <g className="demo-layer-data">
            <rect className="demo-port demo-port-data" x="208" y="126" width="8" height="8" />
          </g>
        </g>

        {/* 触发输入与数据输入连线 */}
        <g className="demo-layer-trigger">
          <path
            d="M124 36 V78"
            className="demo-line demo-line-trigger demo-flow-trigger"
            markerEnd="url(#tutorial-demo-arrow-trigger)"
          />
          <text className="demo-port-label is-trigger" x="129" y="62">
            __trigger
          </text>
        </g>
        <g className="demo-layer-data">
          <path
            d="M48 159 H52 V130 H56"
            className="demo-line demo-line-data demo-data-input"
            markerEnd="url(#tutorial-demo-arrow-data)"
          />
        </g>

        {/* __done 状态徽标 */}
        <g className="demo-layer-trigger">
          <rect
            className={`demo-done-chip${triggerHigh ? ' is-high' : ''}`}
            x="70"
            y="150"
            width="66"
            height="18"
            rx="9"
          />
          <text
            className={`demo-done-text${triggerHigh ? ' is-high' : ''}`}
            x="103"
            y="162.5"
            textAnchor="middle"
          >
            __done = {doneValue}
          </text>
          <rect
            className={`demo-done-chip${triggerHigh ? ' is-high' : ''}`}
            x="226"
            y="150"
            width="66"
            height="18"
            rx="9"
          />
          <text
            className={`demo-done-text${triggerHigh ? ' is-high' : ''}`}
            x="259"
            y="162.5"
            textAnchor="middle"
          >
            __done = {doneValue}
          </text>
        </g>
      </svg>

      <div className={`tutorial-demo-status${triggerHigh ? '' : ' is-frozen'}`} role="status">
        {triggerHigh
          ? '触发为高：先执行 A，再经 A.__done 在同一个 tick 触发并执行 B；数值沿白线传递。'
          : '触发为低：A、B 整条作用域冻结且不读取输入；数据输出保持 6 / 12，__done 清零。'}
      </div>
      <p className="tutorial-demo-hint">
        点上面的图层按钮可单独隐藏某一种信号；点「触发」开关切换高低，观察冻结与作用域传递。
      </p>
    </div>
  )
}
