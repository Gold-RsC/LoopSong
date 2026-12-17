import { useEffect, useRef, useState, type DragEvent } from 'react'

/* ── 图例 / 基础流程图 ───────────────────────────────── */

const FLOW_STEPS = [
  {
    id: 'place',
    label: '放元件',
    hint: '左侧库单击或拖入',
    icon: (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <rect x="4" y="4" width="16" height="16" rx="3" />
        <path d="M12 8v8M8 12h8" />
      </svg>
    ),
  },
  {
    id: 'connect',
    label: '连线',
    hint: '输出拖到输入',
    icon: (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="6" cy="12" r="2.5" />
        <circle cx="18" cy="12" r="2.5" />
        <path d="M8.5 12h7" />
      </svg>
    ),
  },
  {
    id: 'tune',
    label: '改参数',
    hint: '右侧属性面板',
    icon: (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M5 7h14M5 12h14M5 17h14" />
        <circle cx="9" cy="7" r="2" />
        <circle cx="15" cy="12" r="2" />
        <circle cx="10" cy="17" r="2" />
      </svg>
    ),
  },
  {
    id: 'run',
    label: '运行',
    hint: '看波形与读数',
    icon: (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="8.5" />
        <path d="M10 8.5l5.5 3.5-5.5 3.5z" fill="currentColor" stroke="none" />
      </svg>
    ),
  },
]

export function TutorialFlowMap({ compact = false }: { compact?: boolean }) {
  return (
    <div
      className={`tutorial-visual tv-flow${compact ? ' is-compact' : ''}`}
      data-testid="tutorial-flow-map"
    >
      <div className="tv-flow-steps">
        {FLOW_STEPS.map((step, index) => (
          <div className="tv-flow-item" key={step.id}>
            <div className="tv-flow-step">
              {compact && (
                <span className="tv-flow-check" aria-hidden="true">
                  ✓
                </span>
              )}
              <span className="tv-flow-icon">{step.icon}</span>
              <strong>{step.label}</strong>
              <span>{step.hint}</span>
            </div>
            {index < FLOW_STEPS.length - 1 && (
              <span className="tv-flow-arrow" aria-hidden="true">
                →
              </span>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}

/* ── 第一步：放置元件交互图 ───────────────────────────── */

interface MockPart {
  id: string
  label: string
  signal: 'data' | 'bool' | 'trigger' | 'measure'
}

interface MockGroup {
  id: string
  label: string
  parts: MockPart[]
}

const MOCK_LIBRARY: MockGroup[] = [
  {
    id: 'source',
    label: '信号源',
    parts: [
      { id: 'sine', label: '正弦信号源', signal: 'data' },
      { id: 'constant', label: '常量', signal: 'data' },
      { id: 'triggerClock', label: '周期触发', signal: 'trigger' },
    ],
  },
  {
    id: 'math',
    label: '数学',
    parts: [
      { id: 'gain', label: '增益', signal: 'data' },
      { id: 'sum', label: '加减', signal: 'data' },
      { id: 'compare', label: '比较', signal: 'bool' },
    ],
  },
  {
    id: 'logic',
    label: '逻辑',
    parts: [
      { id: 'and', label: '与', signal: 'bool' },
      { id: 'not', label: '非', signal: 'bool' },
    ],
  },
  {
    id: 'meter',
    label: '示波器',
    parts: [
      { id: 'scope', label: '示波器', signal: 'measure' },
      { id: 'probe', label: '数显笔', signal: 'measure' },
    ],
  },
]

const SIGNAL_LABEL: Record<MockPart['signal'], string> = {
  data: '数值',
  bool: 'bool',
  trigger: '触发',
  measure: '测量',
}

export function TutorialPlaceDemo() {
  const [query, setQuery] = useState('')
  const [openGroup, setOpenGroup] = useState<string | null>('source')
  const [placed, setPlaced] = useState<
    { key: number; id: string; label: string; signal: MockPart['signal'] }[]
  >([])
  const nextKey = useRef(0)
  const keyword = query.trim()

  const placePart = (part: MockPart) => {
    const key = nextKey.current
    nextKey.current += 1
    setPlaced((previous) => [
      ...previous.slice(-2),
      { key, id: part.id, label: part.label, signal: part.signal },
    ])
  }

  const findPart = (id: string): MockPart | undefined => {
    for (const group of MOCK_LIBRARY) {
      const part = group.parts.find((entry) => entry.id === id)
      if (part) {
        return part
      }
    }
    return undefined
  }

  const groups = MOCK_LIBRARY.map((group) => ({
    ...group,
    parts: keyword ? group.parts.filter((part) => part.label.includes(keyword)) : group.parts,
  })).filter((group) => group.parts.length > 0)

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    const part = findPart(event.dataTransfer.getData('text/plain'))
    if (part) {
      placePart(part)
    }
  }

  return (
    <div className="tutorial-visual tv-place" data-testid="tutorial-place-demo">
      <div className="tv-place-library">
        <div className="tv-mock-search">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="10.5" cy="10.5" r="5.5" />
            <path d="M15 15l4 4" />
          </svg>
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="搜索元件…"
            aria-label="演示：搜索元件"
          />
        </div>
        <div className="tv-place-groups">
          {groups.map((group) => {
            const expanded = Boolean(keyword) || openGroup === group.id
            return (
              <div className="tv-place-group" key={group.id}>
                <button
                  type="button"
                  className="tv-place-group-head"
                  aria-expanded={expanded}
                  onClick={() =>
                    setOpenGroup((current) => (current === group.id && !keyword ? null : group.id))
                  }
                >
                  <span className={`tv-caret${expanded ? ' is-open' : ''}`} aria-hidden="true">
                    ▸
                  </span>
                  <span>{group.label}</span>
                  <span className="tv-place-group-count">{group.parts.length}</span>
                </button>
                {expanded && (
                  <div className="tv-place-items">
                    {group.parts.map((part) => (
                      <button
                        key={part.id}
                        type="button"
                        className="tv-part-chip"
                        draggable
                        onDragStart={(event) => {
                          event.dataTransfer.setData('text/plain', part.id)
                          event.dataTransfer.effectAllowed = 'copy'
                        }}
                        onClick={() => placePart(part)}
                      >
                        <span className={`tv-part-dot is-${part.signal}`} aria-hidden="true" />
                        {part.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )
          })}
          {groups.length === 0 && <span className="tv-place-no-match">没有匹配的演示元件</span>}
        </div>
      </div>
      <div
        className="tv-place-canvas"
        onDragOver={(event) => event.preventDefault()}
        onDrop={handleDrop}
      >
        <span className="tv-canvas-caption">
          画布 <em>{placed.length > 0 ? `已放 ${placed.length} 个元件` : '把元件放到这里'}</em>
        </span>
        {placed.length === 0 ? (
          <div className="tv-place-empty">
            <span className="tv-place-empty-arrow" aria-hidden="true">
              ←
            </span>
            <span>点左侧元件，或按住把它拖进来</span>
          </div>
        ) : (
          placed.map((item, index) => (
            <div key={item.key} className={`tv-mock-node tv-place-node-${index}`}>
              <div className="tv-mock-node-title">
                {item.label}
                <span className={`tv-mini-tag is-${item.signal}`}>{SIGNAL_LABEL[item.signal]}</span>
              </div>
              <div className="tv-mock-node-ios">
                <span className={`tv-port-dot is-${item.signal}`} />
                <span className="tv-mock-node-io-label">u</span>
                <span className="tv-mock-node-io-line" />
                <span className="tv-mock-node-io-label">y</span>
                <span className={`tv-port-dot is-${item.signal}`} />
              </div>
            </div>
          ))
        )}
        {placed.length > 0 && (
          <button type="button" className="tv-mini-reset" onClick={() => setPlaced([])}>
            清空
          </button>
        )}
      </div>
    </div>
  )
}

/* ── 第二步：连线交互图 ──────────────────────────────── */

type ConnectTone = 'idle' | 'ok' | 'warn'

export function TutorialConnectDemo() {
  const [armed, setArmed] = useState(false)
  const [connected, setConnected] = useState(false)
  const [message, setMessage] = useState<{ text: string; tone: ConnectTone }>({
    text: '点一下左侧输出端口 v，再点增益的 u 输入或增益节点。',
    tone: 'idle',
  })

  const reset = () => {
    setArmed(false)
    setConnected(false)
    setMessage({ text: '再试一次：先点输出端口 v，再点目标输入或节点。', tone: 'idle' })
  }

  const handleSourceClick = () => {
    setArmed(true)
    setConnected(false)
    setMessage({ text: '已选中输出 v（白 = 数值）。现在点增益的 u 输入端口。', tone: 'idle' })
  }

  const handleDataInputClick = () => {
    if (!armed) {
      setMessage({ text: '先从左侧的输出端口 v 开始拖 / 点。', tone: 'warn' })
      return
    }
    setArmed(false)
    setConnected(true)
    setMessage({ text: '连接成功！白线传数值，增益的 u 读到了 v。', tone: 'ok' })
  }

  const handleTriggerInputClick = () => {
    if (!armed) {
      setMessage({ text: '先从左侧的输出端口 v 开始拖 / 点。', tone: 'warn' })
      return
    }
    setMessage({ text: '类型不匹配：白色数值输出不能接洋红触发输入。', tone: 'warn' })
  }

  const handleNodeClick = () => {
    if (connected) {
      setMessage({ text: '已经连好啦，点 v 可以重新连线。', tone: 'ok' })
      return
    }
    if (!armed) {
      setMessage({ text: '也可以先点输出端口 v，再直接点整个目标节点。', tone: 'warn' })
      return
    }
    setArmed(false)
    setConnected(true)
    setMessage({ text: '自动匹配成功：已接到空闲且类型匹配的 u 输入。', tone: 'ok' })
  }

  return (
    <div className="tutorial-visual tv-connect" data-testid="tutorial-connect-demo">
      <div className="tv-connect-head">
        <span className="tv-visual-caption">
          <b>点输出 → 点输入</b>（或点目标节点自动匹配）
        </span>
        <div className="tv-signal-legend">
          <span>
            <i className="tv-line-swatch is-data" aria-hidden="true" />
            数值
          </span>
          <span>
            <i className="tv-line-swatch is-bool" aria-hidden="true" />
            bool
          </span>
          <span>
            <i className="tv-line-swatch is-trigger" aria-hidden="true" />
            触发
          </span>
        </div>
      </div>
      <svg
        className="tv-connect-svg"
        viewBox="0 0 720 220"
        role="img"
        aria-label="连线演示：正弦信号源的数值输出 v 连接到增益 gain 的输入 u；增益还有洋红色触发输入。"
      >
        <defs>
          <marker
            id="tv-connect-arrow"
            viewBox="0 0 10 10"
            refX="8"
            refY="5"
            markerWidth="5"
            markerHeight="5"
            orient="auto-start-reverse"
          >
            <path d="M1 1 L9 5 L1 9 Z" className="tv-arrow-data" />
          </marker>
        </defs>

        <rect className="tv-connect-node-box" x="30" y="54" width="160" height="104" rx="12" />
        <text className="tv-connect-node-title" x="110" y="86" textAnchor="middle">
          正弦信号源
        </text>
        <text className="tv-connect-node-sub" x="110" y="106" textAnchor="middle">
          v = sin(ωt)
        </text>
        <text className="tv-connect-port-label" x="168" y="94" textAnchor="end">
          v
        </text>

        <g className="tv-connect-node" onClick={handleNodeClick}>
          <rect
            className={`tv-connect-node-box${connected ? ' is-target-hit' : ''}`}
            x="330"
            y="38"
            width="200"
            height="142"
            rx="12"
          />
          <text className="tv-connect-node-title" x="430" y="72" textAnchor="middle">
            增益 gain
          </text>
          <text className="tv-connect-node-sub" x="430" y="92" textAnchor="middle">
            y = u × k
          </text>
          <text className="tv-connect-port-label is-data" x="348" y="102">
            u
          </text>
          <text className="tv-connect-port-label is-trigger" x="348" y="152">
            触发
          </text>
          <text className="tv-connect-port-label is-data" x="512" y="102" textAnchor="end">
            y
          </text>
          {/* 点击节点主体自动匹配；放在文字之上、端口之下 */}
          <rect
            className="tv-connect-node-hit"
            x="330"
            y="38"
            width="200"
            height="142"
            rx="12"
            onClick={handleNodeClick}
          />
        </g>

        <circle
          className="tv-connect-port is-data"
          cx="190"
          cy="106"
          r="7"
          onClick={handleSourceClick}
        />
        {armed && <circle className="tv-connect-arm" cx="190" cy="106" r="14" />}
        <circle
          className="tv-connect-port-hit"
          cx="190"
          cy="106"
          r="16"
          onClick={handleSourceClick}
        >
          <title>输出端口 v：点击开始连线</title>
        </circle>

        <circle
          className="tv-connect-port is-data"
          cx="330"
          cy="96"
          r="7"
          onClick={handleDataInputClick}
        />
        <circle
          className="tv-connect-port-hit"
          cx="330"
          cy="96"
          r="15"
          onClick={handleDataInputClick}
        >
          <title>输入端口 u（数值）：点击完成连线</title>
        </circle>

        <polygon
          className="tv-connect-port is-trigger"
          points="330,128 340,140 330,152 320,140"
          onClick={handleTriggerInputClick}
        />
        <polygon
          className="tv-connect-port-hit"
          points="330,124 344,140 330,156 316,140"
          onClick={handleTriggerInputClick}
        >
          <title>触发输入：洋红端口只接受触发线</title>
        </polygon>

        <circle className="tv-connect-port is-data" cx="530" cy="96" r="7" />

        {connected && (
          <path
            className="tv-connect-wire"
            d="M198 106 C 254 106, 268 96, 320 96"
            markerEnd="url(#tv-connect-arrow)"
          />
        )}
      </svg>
      <div className="tv-connect-footer">
        <span className={`tv-connect-status is-${message.tone}`} role="status">
          {message.text}
        </span>
        <button
          type="button"
          className="tv-mini-btn"
          onClick={reset}
          disabled={!armed && !connected}
        >
          重新连线
        </button>
      </div>
    </div>
  )
}

/* ── 第三步：属性面板交互图 ──────────────────────────── */

export function TutorialInspectorDemo() {
  const [gain, setGain] = useState(2)
  const inputValue = 2
  const outputValue = inputValue * gain

  return (
    <div className="tutorial-visual tv-inspector" data-testid="tutorial-inspector-demo">
      <div className="tv-inspector-stage">
        <div className="tv-mock-node is-selected tv-inspector-node">
          <div className="tv-mock-node-title">
            增益 <span>gain</span>
          </div>
          <div className="tv-io-row">
            <span className="tv-port-dot is-data" aria-hidden="true" />
            <span>u</span>
            <span className="tv-required-dot" aria-hidden="true" />
            <b>{inputValue.toFixed(2)} V</b>
          </div>
          <div className="tv-io-row is-out">
            <b>{outputValue.toFixed(2)} V</b>
            <span>y</span>
            <span className="tv-port-dot is-data" aria-hidden="true" />
          </div>
          <div className="tv-mock-param">k = {gain.toFixed(1)}</div>
        </div>
        <span className="tv-inspector-arrow" aria-hidden="true">
          →
        </span>
        <div className="tv-mock-inspector">
          <div className="tv-mock-inspector-head">属性 · 增益 gain</div>
          <label className="tv-mock-field">
            <span>参数 k</span>
            <input
              type="range"
              min="0.5"
              max="5"
              step="0.5"
              value={gain}
              onChange={(event) => setGain(Number(event.target.value))}
              aria-label="演示：增益参数 k"
            />
            <b>{gain.toFixed(1)}</b>
          </label>
          <div className="tv-mock-field is-static">
            <span>输入 u</span>
            <span className="tv-mock-value">
              {inputValue.toFixed(2)}
              <em>未接线 · 常数设定值</em>
            </span>
          </div>
        </div>
      </div>
      <div className="tv-chip-row">
        <span className="tv-chip">
          <i className="tv-required-dot" aria-hidden="true" /> 红点 = 必需输入
        </span>
        <span className="tv-chip">运行中改参数 → 下一 tick 生效</span>
        <span className="tv-chip">改连线 → 先暂停</span>
      </div>
    </div>
  )
}

/* ── 第四步：运行与示波器交互图 ──────────────────────── */

export function TutorialRunDemo() {
  const [running, setRunning] = useState(false)
  const [tick, setTick] = useState(0)

  useEffect(() => {
    if (!running) {
      return
    }
    const timer = window.setInterval(() => {
      setTick((value) => value + 1)
    }, 70)
    return () => window.clearInterval(timer)
  }, [running])

  const phase = (tick * 0.24) % (Math.PI * 2)
  const wavePath = Array.from({ length: 141 }, (_, index) => {
    const t = index / 140
    const x = 10 + t * 500
    const y = 70 - Math.sin(t * Math.PI * 6 + phase) * 42
    return `${index === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`
  }).join(' ')
  const probeValue = (2.5 * Math.sin(phase)).toFixed(2)

  return (
    <div className="tutorial-visual tv-run" data-testid="tutorial-run-demo">
      <div className="tv-run-side">
        <div className="tv-run-controls">
          <button
            type="button"
            className="tv-control-btn is-primary"
            onClick={() => setRunning((value) => !value)}
          >
            {running ? '⏸ 暂停演示' : '▶ 运行演示'}
          </button>
          <button
            type="button"
            className="tv-control-btn"
            onClick={() => {
              setRunning(false)
              setTick((value) => value + 1)
            }}
          >
            ⏭ 单步
          </button>
          <button
            type="button"
            className="tv-control-btn"
            onClick={() => {
              setRunning(false)
              setTick(0)
            }}
          >
            ↺ 复位
          </button>
        </div>
        <div className="tv-run-readout">
          <span>
            tick <b>{tick}</b>
          </span>
          <span>
            数显笔 <b>{probeValue} V</b>
          </span>
        </div>
        <div className="tv-keycaps">
          <span>
            <kbd>Space</kbd> 运行 / 暂停
          </span>
          <span>
            <kbd>S</kbd> 单步
          </span>
          <span>
            <kbd>R</kbd> 复位
          </span>
        </div>
      </div>
      <div className="tv-scope-mock">
        <div className="tv-scope-head">
          <span>示波器 · ch1（正弦 2.5 V）</span>
          <span>{running ? '● 采样中' : '⏸ 已暂停'}</span>
        </div>
        <svg className="tv-scope-svg" viewBox="0 0 520 140" role="img" aria-label="示波器模拟波形">
          <g className="tv-scope-grid" aria-hidden="true">
            <line x1="10" y1="28" x2="510" y2="28" />
            <line x1="10" y1="70" x2="510" y2="70" />
            <line x1="10" y1="112" x2="510" y2="112" />
            <line x1="135" y1="8" x2="135" y2="132" />
            <line x1="260" y1="8" x2="260" y2="132" />
            <line x1="385" y1="8" x2="385" y2="132" />
          </g>
          <path className="tv-scope-wave" d={wavePath} />
        </svg>
      </div>
    </div>
  )
}

/* ── 触发与作用域：节点状态交互解剖图 ────────────────── */

type AnatomyMode = 'active' | 'frozen' | 'root'

const ANATOMY_MODES: { id: AnatomyMode; label: string }[] = [
  { id: 'active', label: '触发有效' },
  { id: 'frozen', label: '触发无效' },
  { id: 'root', label: '断开触发线' },
]

const ANATOMY_CAPTIONS: Record<AnatomyMode, string> = {
  active: '触发有效 → A 读取输入并执行 → 「完成」(__done) 在同一 tick 内把触发传给下游 B。',
  frozen: '触发无效 → A 冻结：不读取输入、数据输出保持；没有完成信号，B 也收不到触发。',
  root: '触发线断开 → A 回到根作用域：每 tick 执行且没有 __done，也不再触发 B。',
}

export function TutorialNodeAnatomy() {
  const [mode, setMode] = useState<AnatomyMode>('active')
  const isActive = mode === 'active'
  const isFrozen = mode === 'frozen'
  const isRoot = mode === 'root'
  const statusText = isActive
    ? '已执行 · 完成'
    : isFrozen
      ? '冻结 · 不读取'
      : '根作用域 · 每 tick 执行'
  const valueText = isFrozen ? 'y = 4（保持）' : 'y = 4'
  const bStatus = isActive ? '已执行' : isFrozen ? '冻结' : '根作用域'
  const wireState = isActive ? 'is-live' : isFrozen ? 'is-low' : 'is-hidden'

  return (
    <div className="tutorial-visual tv-anatomy" data-testid="tutorial-node-anatomy">
      <div className="tv-anatomy-controls" role="group" aria-label="触发节点状态演示">
        {ANATOMY_MODES.map((entry) => (
          <button
            key={entry.id}
            type="button"
            className={`tv-segment-btn${mode === entry.id ? ' is-active' : ''}`}
            aria-pressed={mode === entry.id}
            onClick={() => setMode(entry.id)}
          >
            {entry.label}
          </button>
        ))}
      </div>
      <svg
        className="tv-anatomy-svg"
        viewBox="0 0 720 230"
        role="img"
        aria-label="触发节点状态演示：触发有效时执行并传递 __done，触发无效时冻结保持输出，断开触发线后回到根作用域。"
      >
        <defs>
          <marker
            id="tv-an-wire-arrow"
            viewBox="0 0 10 10"
            refX="8"
            refY="5"
            markerWidth="5.5"
            markerHeight="5.5"
            orient="auto-start-reverse"
          >
            <path d="M1 1 L9 5 L1 9 Z" className="tv-an-arrow-trigger" />
          </marker>
          <marker
            id="tv-an-data-arrow"
            viewBox="0 0 10 10"
            refX="8"
            refY="5"
            markerWidth="5"
            markerHeight="5"
            orient="auto-start-reverse"
          >
            <path d="M1 1 L9 5 L1 9 Z" className="tv-arrow-data" />
          </marker>
        </defs>

        {/* 触发源（根作用域，不属于作用域成员） */}
        <g className={`tv-an-source${isActive ? ' is-live' : ''}`}>
          <rect className="tv-an-source-box" x="24" y="52" width="140" height="76" rx="10" />
          <text className="tv-an-source-title" x="94" y="82" textAnchor="middle">
            触发源
          </text>
          <text className="tv-an-source-sub" x="94" y="102" textAnchor="middle">
            电平触发
          </text>
          <polygon
            className={`tv-an-port-trigger${isActive ? '' : ' is-dim'}`}
            points="164,82 172,90 164,98 156,90"
          />
        </g>

        {/* bool 数据标志 → 触发源（简化的数据输入示意） */}
        <rect className="tv-an-data-pill" x="24" y="132" width="72" height="24" rx="7" />
        <text className="tv-an-data-text" x="60" y="148" textAnchor="middle">
          u = 2
        </text>
        <path
          className={`tv-an-wire tv-an-wire-data ${wireState}`}
          d="M96 144 C 160 144, 220 140, 282 140"
          markerEnd="url(#tv-an-data-arrow)"
        />

        {/* 触发源 → A.__trigger */}
        <path
          className={`tv-an-wire tv-an-wire-trigger ${wireState}`}
          d="M172 90 H282"
          markerEnd="url(#tv-an-wire-arrow)"
        />
        {isRoot ? (
          <text className="tv-an-wire-note is-low" x="228" y="78" textAnchor="middle">
            触发线断开
          </text>
        ) : (
          <text
            className={`tv-an-wire-note${isActive ? '' : ' is-low'}`}
            x="228"
            y="78"
            textAnchor="middle"
          >
            {isActive ? '发出触发' : '无触发'}
          </text>
        )}

        {/* 节点 A */}
        <g
          className={`tv-an-node${isActive ? ' is-active' : isFrozen ? ' is-frozen' : ' is-root'}`}
        >
          <rect className="tv-an-node-box" x="290" y="28" width="210" height="156" rx="12" />
          <text className="tv-an-node-title" x="395" y="54" textAnchor="middle">
            A · 增益 ×2
          </text>
          <rect
            className={`tv-an-status-pill is-${mode}`}
            x="312"
            y="64"
            width="166"
            height="25"
            rx="12.5"
          />
          <text className={`tv-an-status-text is-${mode}`} x="395" y="80" textAnchor="middle">
            {statusText}
          </text>
          <text className="tv-an-node-value" x="395" y="108" textAnchor="middle">
            {valueText}
          </text>
          <text className="tv-an-port-label is-data" x="306" y="146">
            u
          </text>
          <text className="tv-an-port-label is-data" x="484" y="146" textAnchor="end">
            y
          </text>
          <circle className="tv-an-port-data" cx="290" cy="140" r="6.5" />
          <circle className="tv-an-port-data" cx="500" cy="140" r="6.5" />
          {isRoot ? (
            <>
              <polygon
                className="tv-an-port-trigger is-ghost"
                points="290,82 298,90 290,98 282,90"
              />
              <text className="tv-an-done-absent" x="492" y="128" textAnchor="end">
                无 __done
              </text>
            </>
          ) : (
            <>
              <polygon
                className={`tv-an-port-trigger${isFrozen ? ' is-dim' : ''}`}
                points="290,82 298,90 290,98 282,90"
              />
              <polygon
                className={`tv-an-port-trigger${isFrozen ? ' is-dim' : ''}`}
                points="500,82 508,90 500,98 492,90"
              />
              <text className="tv-an-done-label" x="492" y="128" textAnchor="end">
                __done
              </text>
            </>
          )}
        </g>

        {/* A.__done → B.__trigger */}
        <path
          className={`tv-an-wire tv-an-wire-trigger ${wireState}`}
          d="M508 90 H582"
          markerEnd="url(#tv-an-wire-arrow)"
        />
        {!isRoot && (
          <text
            className={`tv-an-wire-note${isActive ? '' : ' is-low'}`}
            x="545"
            y="78"
            textAnchor="middle"
          >
            {isActive ? '完成 → 触发' : '无完成信号'}
          </text>
        )}

        {/* 下游 B */}
        <g className={`tv-an-downstream${isActive ? ' is-active' : isFrozen ? ' is-frozen' : ''}`}>
          <rect className="tv-an-b-box" x="590" y="48" width="116" height="104" rx="12" />
          <text className="tv-an-b-title" x="648" y="78" textAnchor="middle">
            下游 B
          </text>
          <rect
            className={`tv-an-b-pill is-${mode}`}
            x="606"
            y="90"
            width="84"
            height="23"
            rx="11.5"
          />
          <text className={`tv-an-b-text is-${mode}`} x="648" y="105" textAnchor="middle">
            {bStatus}
          </text>
          <polygon
            className={`tv-an-port-trigger${isRoot ? ' is-ghost' : isFrozen ? ' is-dim' : ''}`}
            points="590,82 598,90 590,98 582,90"
          />
        </g>
      </svg>
      <p className={`tv-anatomy-caption is-${mode}`}>{ANATOMY_CAPTIONS[mode]}</p>
      <div className="tv-anatomy-rules">
        <div className="tv-rule-card">
          <strong>触发源在「元件库 → 触发」</strong>
          <div className="tv-rule-chips">
            <span>周期触发</span>
            <span>启动触发</span>
            <span>边沿 / 电平触发</span>
            <span>triggerToData</span>
          </div>
        </div>
        <div className="tv-rule-card is-ok">
          <strong>数据 / bool 反馈环</strong>
          <span className="tv-rule-mark">↻ ✓ 允许 · 自动延迟 1 拍</span>
        </div>
        <div className="tv-rule-card is-no">
          <strong>触发线反馈环</strong>
          <span className="tv-rule-mark">↻ ✗ 不允许成环</span>
        </div>
      </div>
      <p className="tv-anatomy-note">
        真正开启新作用域的是<b>触发源输出</b>或<b>组件 / 函数的 trigger 输出</b>；
        <code>__done</code> 只传递触发，属于同一作用域。
      </p>
    </div>
  )
}

/* ── 进阶：组件库 / 函数库 / getter 卡片 ───────────────── */

export function TutorialLibraryCards() {
  return (
    <div className="tutorial-visual tv-libraries" data-testid="tutorial-library-cards">
      <div className="tv-lib-card is-component">
        <div className="tv-lib-art" aria-hidden="true">
          <svg viewBox="0 0 96 72">
            <rect x="8" y="40" width="34" height="24" rx="5" />
            <rect x="54" y="40" width="34" height="24" rx="5" />
            <rect x="31" y="8" width="34" height="24" rx="5" />
            <path d="M25 40V32h46v8M48 32V24" />
            <circle cx="25" cy="32" r="2.5" />
            <circle cx="71" cy="32" r="2.5" />
          </svg>
        </div>
        <strong>组件库</strong>
        <span className="tv-lib-tagline">封装好的电赛算法积木</span>
        <em>控制器 / 测量 / 功率级 · 可嵌套复用</em>
      </div>
      <div className="tv-lib-card is-function">
        <div className="tv-lib-art" aria-hidden="true">
          <svg viewBox="0 0 96 72">
            <rect x="10" y="10" width="76" height="52" rx="8" />
            <path d="M24 24h18M24 36h28M24 48h14" />
            <circle cx="68" cy="38" r="10" />
            <path d="M63 38l4 4 7-8" />
          </svg>
        </div>
        <strong>函数库</strong>
        <span className="tv-lib-tagline">面向对象的函数对象</span>
        <em>内置算法优先用它 · 节点更少、更快</em>
      </div>
      <div className="tv-lib-card is-getter">
        <div className="tv-lib-art" aria-hidden="true">
          <svg viewBox="0 0 96 72">
            <path d="M8 36c9-14 22-20 34-20s25 6 34 20c-9 14-22 20-34 20S17 50 8 36z" />
            <circle cx="42" cy="36" r="8" />
            <rect x="58" y="16" width="26" height="12" rx="3" className="tv-lib-check" />
            <path d="M62 22l3 3 6-6" className="tv-lib-check-mark" />
            <rect x="58" y="36" width="26" height="12" rx="3" />
            <path d="M62 42h12" />
          </svg>
        </div>
        <strong>getter 特殊节点</strong>
        <span className="tv-lib-tagline">只读状态快照</span>
        <em>右侧属性面板勾选要输出的字段</em>
      </div>
    </div>
  )
}

/* ── 进阶：文件与快捷键视觉板 ─────────────────────────── */

const SHORTCUT_ITEMS: { keys: string[]; label: string }[] = [
  { keys: ['Ctrl', 'Z'], label: '撤销' },
  { keys: ['Ctrl', 'Shift', 'Z'], label: '重做' },
  { keys: ['Ctrl', 'D'], label: '复制' },
  { keys: ['Ctrl', 'A'], label: '全选' },
  { keys: ['Delete'], label: '删除' },
  { keys: ['Ctrl', 'Shift', 'L'], label: '自动布局' },
]

function ActionIcon({ kind }: { kind: 'examples' | 'save' | 'help' }) {
  if (kind === 'examples') {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <rect x="4" y="4" width="6.5" height="6.5" rx="1.5" />
        <rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5" />
        <rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5" />
        <rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5" />
      </svg>
    )
  }
  if (kind === 'save') {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M5 4h11l3 3v13H5z" />
        <path d="M8 4v5h8V4M8 20v-6h8v6" />
      </svg>
    )
  }
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="8.5" />
      <path d="M9.6 9.4a2.6 2.6 0 1 1 4 2.1c-.9.6-1.6 1.1-1.6 2.2" />
      <circle cx="12" cy="16.8" r="0.8" fill="currentColor" stroke="none" />
    </svg>
  )
}

export function TutorialShortcutBoard() {
  return (
    <div className="tutorial-visual tv-shortcuts" data-testid="tutorial-shortcut-board">
      <div className="tv-action-cards">
        <div className="tv-action-card">
          <span className="tv-action-icon">
            <ActionIcon kind="examples" />
          </span>
          <div>
            <strong>示例库</strong>
            <span>顶部「文件 → 打开示例库」</span>
          </div>
        </div>
        <div className="tv-action-card">
          <span className="tv-action-icon">
            <ActionIcon kind="save" />
          </span>
          <div>
            <strong>保存 / 加载工程</strong>
            <span>
              <kbd>Ctrl</kbd>+<kbd>S</kbd> 保存 · <kbd>Ctrl</kbd>+<kbd>O</kbd> 打开
            </span>
          </div>
        </div>
        <div className="tv-action-card">
          <span className="tv-action-icon">
            <ActionIcon kind="help" />
          </span>
          <div>
            <strong>重新打开教程</strong>
            <span>顶部「教程」或页脚「新手教程」</span>
          </div>
        </div>
      </div>
      <div className="tv-key-grid">
        {SHORTCUT_ITEMS.map((item) => (
          <div className="tv-key-item" key={item.label}>
            <span className="tv-keys">
              {item.keys.map((key, index) => (
                <span key={key}>
                  {index > 0 && <i>+</i>}
                  <kbd>{key}</kbd>
                </span>
              ))}
            </span>
            <span>{item.label}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

/* ── 完成：章节回顾板 ────────────────────────────────── */

const RECAP_CHAPTERS = [
  { num: 1, title: '快速上手', text: '放元件 → 连线 → 改参数 → 运行' },
  { num: 2, title: '触发与作用域', text: '触发传递 · 冻结保持 · 悬停看作用域' },
  { num: 3, title: '进阶', text: '组件 / 函数库 · 示例库 · 快捷键' },
]

export function TutorialFinishBoard({ onLoadPractice }: { onLoadPractice: () => void }) {
  return (
    <div className="tutorial-visual tv-finish" data-testid="tutorial-finish-board">
      <div className="tv-finish-chapters">
        {RECAP_CHAPTERS.map((chapter) => (
          <div className="tv-finish-chapter" key={chapter.num}>
            <span className="tv-finish-num">{chapter.num}</span>
            <div>
              <strong>{chapter.title}</strong>
              <span>{chapter.text}</span>
            </div>
            <span className="tv-finish-check" aria-hidden="true">
              ✓
            </span>
          </div>
        ))}
      </div>
      <div className="tv-finish-actions">
        <button type="button" className="btn btn-small btn-primary" onClick={onLoadPractice}>
          载入练习工程
        </button>
        <span>或者直接在左侧拖一个元件，开始搭自己的系统。</span>
      </div>
    </div>
  )
}
