import { useState } from 'react'

interface TriggerHint {
  title: string
  text: string
  action?: boolean
}

const TRIGGER_HINTS: TriggerHint[] = [
  {
    title: '触发源是作用域的起点',
    text: '触发源（周期触发 / 启动触发 / 电平触发）默认位于根作用域，不需要 __trigger。它右侧的 trig 输出发出触发信号，是整条作用域链的源头。',
  },
  {
    title: '把触发接到节点的 __trigger',
    text: '触发源的 trig 接到 A 的「触发」输入（__trigger）后，A 进入这个触发作用域；接入触发后，节点才会出现右侧的「完成」输出（__done）。',
  },
  {
    title: 'trigger → done → trigger 往下传',
    text: '触发信号有效时 A 执行；执行完成后，A 的「完成」输出（__done）作为触发信号接到 B 的「触发」输入（__trigger），同一 tick 内先 A 后 B。B 的 __done 还能继续接 C，或同时扇出给多个下游。',
  },
  {
    title: '触发源停止时，传递也会停止',
    text: '点「切到无触发」或上方「触发源」开关：bool 标志变为 0，电平触发源不再发出触发；A 收不到触发就冻结，不读取输入、数据输出保持；A 没有完成信号，所以 B 也收不到触发而冻结。再恢复触发，整条链重新传递。注意：这里只是停止发出触发信号，不是拔掉触发线——完全断开触发线会让元件回到根作用域、每个 tick 都执行。',
    action: true,
  },
  {
    title: '作用域规则别混淆',
    text: '未接 __trigger 的根作用域节点每 tick 执行且没有 __done；每个 __trigger 只允许一个触发来源（不能汇合）；触发依赖不能成环。数据线与 bool 线可以形成反馈环（回边自动延迟一拍），触发线不行。跨作用域组合条件用 bool 标志 + 逻辑运算 + triggerOut；触发要参与数值计算时用 triggerToData 转成 0 / 1。',
  },
]

/**
 * 新手教程中的交互式迷你演示：
 * - 三个流层可独立显示 / 隐藏（白：数据、绿：bool、洋红：触发）；
 * - 触发源 → A.__trigger → A.__done → B.__trigger 的触发传递；
 * - 切换触发源开关，直接观察作用域冻结、输出保持与完成信号不再向下游传递；
 * - “下一步提示”逐步高亮对应部位并给出详细解释。
 */
export default function TutorialTriggerDemo() {
  const [showData, setShowData] = useState(true)
  const [showBool, setShowBool] = useState(true)
  const [showTrigger, setShowTrigger] = useState(true)
  const [triggerHigh, setTriggerHigh] = useState(true)
  const [hintIndex, setHintIndex] = useState(0)

  const hint = TRIGGER_HINTS[hintIndex] as TriggerHint
  const lastHint = hintIndex === TRIGGER_HINTS.length - 1
  const valueA = triggerHigh ? 'y = 6' : 'y = 6（保持）'
  const valueB = triggerHigh ? 'y = 12' : 'y = 12（保持）'
  const nodeStatus = triggerHigh ? '已执行 · 完成' : '冻结 · 不读取'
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
    <div
      className="tutorial-trigger-demo"
      data-testid="tutorial-trigger-demo"
      data-hint={hintIndex}
    >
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
          title="点击切换触发源是否发出触发，观察作用域冻结与触发传递"
          onClick={() => setTriggerHigh((value) => !value)}
        >
          <span className="tutorial-trigger-indicator" aria-hidden="true" />
          {triggerHigh ? '触发源：发出触发' : '触发源：不发出触发'}
        </button>
      </div>

      <div className="tutorial-demo-main">
        <div className="tutorial-demo-stage">
          <svg
            className={svgClass}
            viewBox="0 0 444 196"
            role="img"
            aria-label="触发作用域演示：bool 标志驱动电平触发源，触发源输出 trig 接到 A 的 __trigger，A 执行完成后由 A.__done 接到 B.__trigger；白色数据线从数据 2 经 A 增益 3 到 B 增益 2。"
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
            <g className="demo-layer-trigger demo-part-scope demo-part-done">
              <rect className="demo-scope-ring" x="190" y="46" width="228" height="118" rx="14" />
              <text className="demo-scope-label" x="197" y="59">
                触发作用域（A → B）
              </text>
            </g>

            {/* bool 标志 → 触发源 */}
            <g className="demo-layer-bool demo-part-source">
              <title>bool 标志：逻辑 0 / 1，可驱动电平触发源把条件变成触发</title>
              <rect className="demo-bool-pill" x="4" y="26" width="54" height="22" rx="11" />
              <text className="demo-bool-text" x="31" y="41" textAnchor="middle">
                {triggerHigh ? 'bool = 1' : 'bool = 0'}
              </text>
              <path
                d="M58 37 H72"
                className="demo-line demo-line-bool"
                markerEnd="url(#tutorial-demo-arrow-bool)"
              />
            </g>

            {/* 触发源：根作用域，发出触发 */}
            <g className="demo-layer-trigger demo-part-source">
              <title>
                触发源：默认位于根作用域，不需要 __trigger；trig 输出是这条作用域链的源头
              </title>
              <rect className="demo-trigger-source" x="72" y="10" width="88" height="54" rx="8" />
              <text className="demo-trigger-source-title" x="116" y="29" textAnchor="middle">
                触发源
              </text>
              <text className="demo-trigger-source-text" x="116" y="44" textAnchor="middle">
                电平触发
              </text>
              <rect className="demo-port demo-port-trigger" x="68" y="33" width="8" height="8" />
              <rect className="demo-port demo-port-trigger" x="156" y="33" width="8" height="8" />
              <text className="demo-port-label is-trigger" x="163" y="32">
                trig
              </text>
              <text className="demo-trigger-caption" x="116" y="77" textAnchor="middle">
                触发的源头
              </text>
            </g>

            {/* 数据源 */}
            <g className="demo-layer-data">
              <title>数据源（白色数据流）：只传递数值，不决定执行作用域</title>
              <rect className="demo-data-pill" x="4" y="152" width="54" height="22" rx="6" />
              <text className="demo-data-text" x="31" y="167" textAnchor="middle">
                数据 2
              </text>
              <path
                d="M58 163 H186 V132 H200"
                className="demo-line demo-line-data demo-data-input"
                markerEnd="url(#tutorial-demo-arrow-data)"
              />
            </g>

            {/* 触发源 trig → A.__trigger */}
            <g className="demo-layer-trigger demo-part-trigger-in">
              <title>触发源 trig → A.__trigger：把 A 纳入触发作用域</title>
              <path
                d="M160 37 H182 V78 H200"
                className="demo-line demo-line-trigger demo-flow-trigger"
                markerEnd="url(#tutorial-demo-arrow-trigger)"
              />
            </g>

            {/* 触发传递：A.__done → B.__trigger */}
            <g className="demo-layer-trigger demo-part-done">
              <title>A.__done → B.__trigger：A 执行完成后，在同一 tick 内继续触发 B</title>
              <path
                d="M286 78 H322"
                className="demo-line demo-line-trigger demo-flow-trigger"
                markerEnd="url(#tutorial-demo-arrow-trigger)"
              />
              <text className="demo-port-label is-trigger" x="304" y="71" textAnchor="middle">
                完成
              </text>
              <text className="demo-port-label is-trigger" x="304" y="91" textAnchor="middle">
                触发
              </text>
            </g>

            {/* A → B 的数据线：白色数据流 */}
            <g className="demo-layer-data">
              <title>数据流（白色）：A 的数值输出 y 接到 B 的数据输入 u</title>
              <path
                d="M286 132 H322"
                className="demo-line demo-line-data demo-data-active"
                markerEnd="url(#tutorial-demo-arrow-data)"
              />
            </g>

            {/* 节点 A */}
            <g
              className={`demo-node demo-layer-node demo-part-trigger-in demo-part-done demo-part-scope${triggerHigh ? '' : ' is-frozen'}`}
            >
              <title>
                A：收到 __trigger 后执行；执行完成由 __done
                继续触发下游；冻结时不读取输入并保持数据输出
              </title>
              <rect className="demo-node-box" x="200" y="64" width="86" height="86" rx="9" />
              <text className="demo-node-title" x="243" y="83" textAnchor="middle">
                A · 增益 ×3
              </text>
              <text className="demo-node-value" x="243" y="102" textAnchor="middle">
                {valueA}
              </text>
              <rect
                className={`demo-node-status${triggerHigh ? ' is-active' : ' is-frozen'}`}
                x="209"
                y="112"
                width="68"
                height="19"
                rx="9.5"
              />
              <text
                className={`demo-node-status-text${triggerHigh ? ' is-active' : ' is-frozen'}`}
                x="243"
                y="125"
                textAnchor="middle"
              >
                {nodeStatus}
              </text>
              {/* A 的触发输入 / 数据输入 */}
              <g className="demo-layer-trigger">
                <rect
                  className="demo-port demo-port-trigger"
                  x="196"
                  y="74"
                  width="8"
                  height="8"
                  transform="rotate(45 200 78)"
                />
              </g>
              <g className="demo-layer-data">
                <rect className="demo-port demo-port-data" x="196" y="128" width="8" height="8" />
              </g>
              {/* A 的 __done / y 输出 */}
              <g className="demo-layer-trigger">
                <rect
                  className="demo-port demo-port-trigger"
                  x="282"
                  y="74"
                  width="8"
                  height="8"
                  transform="rotate(45 286 78)"
                />
              </g>
              <g className="demo-layer-data">
                <rect className="demo-port demo-port-data" x="282" y="128" width="8" height="8" />
              </g>
            </g>

            {/* 节点 B */}
            <g
              className={`demo-node demo-layer-node demo-part-done demo-part-scope${triggerHigh ? '' : ' is-frozen'}`}
            >
              <title>
                B：由 A.__done 触发；自己的 __done 还能继续接 C.__trigger 或扇出到多个下游
              </title>
              <rect className="demo-node-box" x="322" y="64" width="86" height="86" rx="9" />
              <text className="demo-node-title" x="365" y="83" textAnchor="middle">
                B · 增益 ×2
              </text>
              <text className="demo-node-value" x="365" y="102" textAnchor="middle">
                {valueB}
              </text>
              <rect
                className={`demo-node-status${triggerHigh ? ' is-active' : ' is-frozen'}`}
                x="331"
                y="112"
                width="68"
                height="19"
                rx="9.5"
              />
              <text
                className={`demo-node-status-text${triggerHigh ? ' is-active' : ' is-frozen'}`}
                x="365"
                y="125"
                textAnchor="middle"
              >
                {nodeStatus}
              </text>
              {/* B 的触发输入 / 数据输入 */}
              <g className="demo-layer-trigger">
                <rect
                  className="demo-port demo-port-trigger"
                  x="318"
                  y="74"
                  width="8"
                  height="8"
                  transform="rotate(45 322 78)"
                />
              </g>
              <g className="demo-layer-data">
                <rect className="demo-port demo-port-data" x="318" y="128" width="8" height="8" />
              </g>
              {/* B 的 __done 可继续接下游 */}
              <g className="demo-layer-trigger">
                <title>B.__done：可继续接 C.__trigger，也可以扇出到多个下游</title>
                <rect
                  className="demo-port demo-port-trigger"
                  x="404"
                  y="74"
                  width="8"
                  height="8"
                  transform="rotate(45 408 78)"
                />
                <text className="demo-port-label is-trigger" x="414" y="81">
                  → C
                </text>
              </g>
            </g>
          </svg>
        </div>

        <aside className="tutorial-demo-side">
          <div className={`tutorial-demo-status${triggerHigh ? '' : ' is-frozen'}`} role="status">
            {triggerHigh
              ? '触发有效（bool = 1）：触发源 → A 收到触发并执行 → A 的完成信号（__done）继续触发 B；A、B 在同一 tick 内顺序执行，数据沿白线传递。'
              : '触发源不发出触发（bool = 0）：A 收不到触发而冻结，不读取输入、数据输出保持；A 没有完成信号，B 也收不到触发而冻结。'}
          </div>

          <div className="tutorial-demo-hint-box" data-testid="tutorial-demo-hint">
            <div className="tutorial-demo-hint-head">
              <span className="tutorial-demo-hint-count">
                提示 {hintIndex + 1} / {TRIGGER_HINTS.length}
              </span>
              <strong className="tutorial-demo-hint-title">{hint.title}</strong>
            </div>
            <p className="tutorial-demo-hint-text">{hint.text}</p>
            <div className="tutorial-demo-hint-actions">
              <button
                className="btn btn-small tutorial-hint-btn"
                type="button"
                disabled={hintIndex === 0}
                onClick={() => setHintIndex((index) => Math.max(0, index - 1))}
              >
                上一步提示
              </button>
              {hint.action && (
                <button
                  className="btn btn-small tutorial-hint-action-btn"
                  type="button"
                  onClick={() => setTriggerHigh((value) => !value)}
                >
                  {triggerHigh ? '切到无触发' : '恢复触发'}
                </button>
              )}
              <button
                className="btn btn-small btn-primary tutorial-hint-btn"
                type="button"
                onClick={() =>
                  setHintIndex((index) => (index >= TRIGGER_HINTS.length - 1 ? 0 : index + 1))
                }
              >
                {lastHint ? '重新提示' : '下一步提示'}
              </button>
            </div>
          </div>

          <p className="tutorial-demo-hint-note">
            点上方图层按钮可单独隐藏某类信号；点「触发源」开关或按提示逐步操作，观察触发如何沿链传递与停止。
          </p>
        </aside>
      </div>
    </div>
  )
}
