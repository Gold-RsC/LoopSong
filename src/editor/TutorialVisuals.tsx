import { useEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent } from 'react'
import {
  blockCategories,
  blockDefinitions,
  getBlockCategory,
  getBlockDefinition,
  isForcedConstexprType,
  type BlockDefinition,
} from '../blocks/catalog'
import { inferConnectionSignalKinds } from '../components/signalTypes'
import type { Simulation } from '../engine/simulation'
import type { ProbeReading, ScopeFrame } from '../engine/types'
import type { BlockInstance, Connection } from '../schema/project'
import { useThemeStore } from '../store/themeStore'
import TutorialBlockCard from './TutorialBlockCard'
import TutorialMiniStage, {
  type TutorialDraftEdge,
  type TutorialEdgeSpec,
  type TutorialWireKind,
} from './TutorialMiniStage'
import {
  DEMO_IDS,
  compileDemoProject,
  createAnatomyDemoSimulation,
  createConnectDemoProject,
  createInspectorDemoBlock,
  createRunDemoProject,
  type AnatomyMode,
  type TriggerDemoSnapshot,
} from './tutorialDemos'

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

/* ── 第一步：放置元件（真实元件库数据 + 真实节点外观） ─── */

const VISIBLE_BLOCKS = blockDefinitions.filter((definition) => !definition.hidden)

function createPlacedBlock(
  definition: BlockDefinition,
  id: string,
  name: string,
  position: { x: number; y: number },
): BlockInstance {
  return {
    id,
    type: definition.type,
    name,
    position,
    params: structuredClone(definition.defaultParams),
    ...(isForcedConstexprType(definition.type) ? { constexpr: true } : {}),
  }
}

export function TutorialPlaceDemo() {
  const [query, setQuery] = useState('')
  const [placed, setPlaced] = useState<BlockInstance[]>([])
  const nextId = useRef(0)
  const canvasRef = useRef<HTMLDivElement>(null)

  const groups = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return blockCategories
      .map((category) => ({
        ...category,
        items: VISIBLE_BLOCKS.filter((definition) => {
          if (definition.category !== category.id) {
            return false
          }
          if (!needle) {
            return true
          }
          return (
            definition.label.toLowerCase().includes(needle) ||
            definition.type.toLowerCase().includes(needle) ||
            definition.description.toLowerCase().includes(needle)
          )
        }),
      }))
      .filter((group) => group.items.length > 0)
  }, [query])

  const placeDefinition = (type: string, dropPoint?: { clientX: number; clientY: number }) => {
    const definition = getBlockDefinition(type)
    if (!definition) {
      return
    }
    const canvas = canvasRef.current
    const rect = canvas?.getBoundingClientRect()
    const id = `demo-place-${nextId.current}`
    nextId.current += 1
    let position = { x: 24, y: 24 }
    if (rect) {
      if (dropPoint) {
        position = {
          x: dropPoint.clientX - rect.left,
          y: dropPoint.clientY - rect.top,
        }
      } else {
        const index = placed.length % 4
        const gridWidth = 2 * 196 + 16
        const startX = Math.max(12, (rect.width - gridWidth) / 2)
        position = {
          x: startX + (index % 2) * (196 + 16),
          y: 30 + Math.floor(index / 2) * 150,
        }
      }
    }
    const count = placed.filter((entry) => entry.type === definition.type).length + 1
    const block = createPlacedBlock(definition, id, `${definition.label} ${count}`, position)
    setPlaced((previous) => [...previous.slice(-3), block])
  }

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    const type = event.dataTransfer.getData('application/x-sim-block')
    if (type) {
      placeDefinition(type, { clientX: event.clientX, clientY: event.clientY })
    }
  }

  return (
    <div className="tutorial-visual tv-place" data-testid="tutorial-place-demo">
      <div className="tv-place-library">
        <div className="library-tabs tv-place-tabs" role="tablist" aria-label="库切换（演示）">
          <span className="library-tab library-tab-active" aria-selected="true">
            元件库
          </span>
          <span className="library-tab">组件库</span>
          <span className="library-tab">函数库</span>
        </div>
        <label className="palette-search tv-place-search">
          <span className="sr-only">搜索元件</span>
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="搜索元件"
            aria-label="演示：搜索元件"
          />
        </label>
        <div className="palette-body tv-place-body">
          {groups.map((group) => (
            <section
              className="palette-category tv-place-category"
              key={group.id}
              style={{ '--cat-color': group.color } as CSSProperties}
            >
              <header className="palette-category-header">
                <span className="cat-dot" aria-hidden="true" />
                <h3>{group.label}</h3>
                <span className="cat-count">{group.items.length}</span>
              </header>
              <ul className="palette-items">
                {group.items.map((item) => (
                  <li key={item.type}>
                    <button
                      className="palette-item"
                      type="button"
                      draggable
                      title={item.description}
                      onDragStart={(event) => {
                        event.dataTransfer.setData('application/x-sim-block', item.type)
                        event.dataTransfer.effectAllowed = 'move'
                      }}
                      onClick={() => placeDefinition(item.type)}
                    >
                      <span className="item-label">{item.label}</span>
                      <span className="item-type">{item.type}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
          {groups.length === 0 && <p className="palette-no-result">没有匹配的元件</p>}
        </div>
      </div>
      <div
        className="tv-place-canvas"
        ref={canvasRef}
        onDragOver={(event) => event.preventDefault()}
        onDrop={handleDrop}
      >
        <span className="tv-canvas-caption">
          画布 <em>单击或拖入放置元件</em>
        </span>
        {placed.length === 0 ? (
          <div className="tv-place-empty">
            <span className="tv-place-empty-arrow" aria-hidden="true">
              ←
            </span>
            <span>从左侧单击或拖入一个元件</span>
          </div>
        ) : (
          placed.map((block) => (
            <div
              key={block.id}
              className="tv-stage-node"
              style={{ left: block.position.x, top: block.position.y }}
            >
              <TutorialBlockCard block={block} blocks={placed} connections={[]} />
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

/* ── 第二步：连线（真实节点外观 + 真实自动匹配规则） ─────── */

type ConnectTone = 'idle' | 'ok' | 'warn'

interface ConnectDragState {
  pointerId: number
  startX: number
  startY: number
  moved: boolean
}

export function TutorialConnectDemo() {
  const project = useMemo(() => createConnectDemoProject(), [])
  const blocks = project.blocks
  const [connections, setConnections] = useState<Connection[]>([])
  const [armed, setArmed] = useState(false)
  const [draft, setDraft] = useState<{ clientX: number; clientY: number } | null>(null)
  const dragRef = useRef<ConnectDragState | null>(null)
  const [message, setMessage] = useState<{ text: string; tone: ConnectTone }>({
    text: '已选择起点：点击目标节点完成连线（Esc 取消）——也可以从输出端口拖到输入端口。',
    tone: 'idle',
  })

  const sourceBlock = blocks.find((block) => block.id === DEMO_IDS.src) as BlockInstance
  const gainBlock = blocks.find((block) => block.id === DEMO_IDS.gain) as BlockInstance
  const connectionKinds = useMemo(
    () => inferConnectionSignalKinds(blocks, connections, [], undefined, []),
    [blocks, connections],
  )

  const reset = () => {
    setConnections([])
    setArmed(false)
    setDraft(null)
    setMessage({
      text: '点一下左侧输出端口 v，再点增益节点（自动匹配空闲且类型匹配的输入），或直接拖到输入端口。',
      tone: 'idle',
    })
  }

  const connectToNode = () => {
    const used = new Set(
      connections
        .filter((connection) => connection.to.blockId === gainBlock.id)
        .map((c) => c.to.port),
    )
    // 与 Canvas.connectToNode 一致：非触发来源自动选第一个空闲且非触发输入（增益只有 u）。
    const freeInput = !used.has('u') ? 'u' : undefined
    if (!freeInput) {
      setArmed(false)
      setMessage({
        text: `「${gainBlock.name}」没有空闲的数据输入端口。`,
        tone: 'warn',
      })
      return
    }
    const connection: Connection = {
      id: `demo-connect-${connections.length + 1}`,
      from: { blockId: sourceBlock.id, port: 'v' },
      to: { blockId: gainBlock.id, port: freeInput },
    }
    setConnections((previous) => [...previous, connection])
    setArmed(false)
    setDraft(null)
    setMessage({
      text: `连接成功：${sourceBlock.name}.v → ${gainBlock.name}.${freeInput}（自动匹配空闲且类型匹配的输入）。`,
      tone: 'ok',
    })
  }

  const connectToInput = (portId: string) => {
    const used = new Set(
      connections
        .filter((connection) => connection.to.blockId === gainBlock.id)
        .map((c) => c.to.port),
    )
    if (used.has(portId)) {
      setArmed(false)
      setMessage({
        text: `「${gainBlock.name}」的端口 ${portId} 已有连线：一个输入只能接一条线。`,
        tone: 'warn',
      })
      return
    }
    const connection: Connection = {
      id: `demo-connect-${connections.length + 1}`,
      from: { blockId: sourceBlock.id, port: 'v' },
      to: { blockId: gainBlock.id, port: portId },
    }
    setConnections((previous) => [...previous, connection])
    setArmed(false)
    setDraft(null)
    setMessage({
      text: `连接成功：${sourceBlock.name}.v → ${gainBlock.name}.${portId}。`,
      tone: 'ok',
    })
  }

  const handleNodeClick = () => {
    if (armed) {
      connectToNode()
      return
    }
    if (connections.length > 0) {
      setMessage({
        text: '已连接。再点左侧输出端口 v，可以尝试再次连接到这个节点。',
        tone: 'ok',
      })
      return
    }
    setMessage({
      text: '先点一下左侧输出端口 v，再点这个目标节点完成连线。',
      tone: 'idle',
    })
  }

  const handleSourcePointerDown = (
    blockId: string,
    portId: string,
    event: React.PointerEvent<HTMLSpanElement>,
  ) => {
    if (blockId !== sourceBlock.id || portId !== 'v') {
      return
    }
    event.preventDefault()
    setArmed(true)
    setMessage({
      text: '已选择起点：点击目标节点完成连线（Esc 取消），或拖到输入端口。',
      tone: 'idle',
    })
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      moved: false,
    }

    const handleMove = (moveEvent: PointerEvent) => {
      const drag = dragRef.current
      if (!drag || moveEvent.pointerId !== drag.pointerId) {
        return
      }
      if (
        !drag.moved &&
        Math.hypot(moveEvent.clientX - drag.startX, moveEvent.clientY - drag.startY) > 4
      ) {
        drag.moved = true
      }
      if (drag.moved) {
        setDraft({ clientX: moveEvent.clientX, clientY: moveEvent.clientY })
      }
    }

    const handleUp = (upEvent: PointerEvent) => {
      window.removeEventListener('pointermove', handleMove)
      window.removeEventListener('pointerup', handleUp)
      const drag = dragRef.current
      dragRef.current = null
      setDraft(null)
      if (!drag || upEvent.pointerId !== drag.pointerId) {
        return
      }
      if (!drag.moved) {
        // 单击输出端口：与实际画布一致，进入“已选择起点”状态，等待点击目标节点。
        return
      }
      const targetElement = document.elementFromPoint(
        upEvent.clientX,
        upEvent.clientY,
      ) as HTMLElement | null
      const handleElement = targetElement?.closest<HTMLElement>('[data-handle-port]')
      const handleBlockId = handleElement?.closest<HTMLElement>('[data-block-id]')?.dataset.blockId
      if (
        handleElement &&
        handleBlockId === gainBlock.id &&
        handleElement.dataset.handleSide === 'input'
      ) {
        const targetPort = handleElement.dataset.handlePort
        if (targetPort === '__trigger') {
          setArmed(false)
          setMessage({
            text: '未连接：类型不匹配——白色数值输出不能直接接洋红触发输入（触发线只接受触发输出）。',
            tone: 'warn',
          })
          return
        }
        if (targetPort === 'u') {
          connectToInput('u')
          return
        }
      }
      const nodeElement = targetElement?.closest<HTMLElement>('[data-block-id]')
      if (nodeElement?.dataset.blockId === gainBlock.id) {
        connectToNode()
        return
      }
      setArmed(false)
      setMessage({
        text: '已取消：连线必须落在目标输入端口或目标节点上。',
        tone: 'idle',
      })
    }

    window.addEventListener('pointermove', handleMove)
    window.addEventListener('pointerup', handleUp)
  }

  const edges: TutorialEdgeSpec[] = connections.map((connection) => ({
    id: connection.id,
    from: connection.from,
    to: connection.to,
    kind: connectionKinds.get(connection.id) ?? 'number',
  }))
  const draftEdge: TutorialDraftEdge | null = draft
    ? {
        blockId: sourceBlock.id,
        port: 'v',
        clientX: draft.clientX,
        clientY: draft.clientY,
        kind: 'number',
      }
    : null

  return (
    <div className="tutorial-visual tv-connect" data-testid="tutorial-connect-demo">
      <div className="tv-connect-head">
        <span className="tv-visual-caption">
          <b>点输出端口 v → 点目标节点</b>：自动接到空闲且类型匹配的输入；拖线可指定端口
        </span>
        <div className="tv-signal-legend">
          <span>
            <i className="tv-line-swatch is-data" aria-hidden="true" />
            数值（白）
          </span>
          <span>
            <i className="tv-line-swatch is-bool" aria-hidden="true" />
            bool（绿）
          </span>
          <span>
            <i className="tv-line-swatch is-trigger" aria-hidden="true" />
            触发（洋红）
          </span>
        </div>
      </div>
      <TutorialMiniStage className="tv-connect-stage" edges={edges} draftEdge={draftEdge}>
        <div className="tv-stage-node tv-connect-source">
          <TutorialBlockCard
            block={sourceBlock}
            blocks={blocks}
            connections={connections}
            onOutputPointerDown={handleSourcePointerDown}
          />
        </div>
        <div className="tv-stage-node tv-connect-gain" onClick={handleNodeClick}>
          <TutorialBlockCard block={gainBlock} blocks={blocks} connections={connections} />
        </div>
      </TutorialMiniStage>
      <div className="tv-connect-footer">
        <span className={`tv-connect-status is-${message.tone}`} role="status">
          {message.text}
        </span>
        <button
          type="button"
          className="tv-mini-btn"
          onClick={reset}
          disabled={connections.length === 0 && !armed && !draft}
        >
          重新连线
        </button>
      </div>
      <div className="tv-chip-row">
        <span className="tv-chip">白色 = 数值 · 绿色 = bool · 洋红 = 触发</span>
        <span className="tv-chip">拖线：输出手柄 → 指定输入端口</span>
        <span className="tv-chip">一个输入只能接一条线</span>
      </div>
    </div>
  )
}

/* ── 第三步：属性面板（真实 Inspector 表单与标签） ───────── */

export function TutorialInspectorDemo() {
  const [name, setName] = useState('增益 ×2')
  const [gainK, setGainK] = useState(2)
  const [inputText, setInputText] = useState('')

  const parsedInput = inputText.trim() === '' ? undefined : Number(inputText)
  const inputValue =
    parsedInput !== undefined && Number.isFinite(parsedInput) ? parsedInput : undefined
  const block = useMemo(
    () => createInspectorDemoBlock(name.trim() || '增益', gainK, inputValue),
    [name, gainK, inputValue],
  )
  const blocks = useMemo(() => [block], [block])
  const mathColor = getBlockCategory('math').color

  return (
    <div className="tutorial-visual tv-inspector" data-testid="tutorial-inspector-demo">
      <div className="tv-inspector-stage">
        <div className="tv-inspector-canvas-side">
          <span className="tv-visual-caption">画布上的元件（选中）</span>
          <div className="tv-inspector-node-wrap">
            <TutorialBlockCard block={block} blocks={blocks} connections={[]} selected />
          </div>
        </div>
        <span className="tv-inspector-arrow" aria-hidden="true">
          →
        </span>
        <aside className="panel inspector tv-inspector-panel" aria-label="属性面板（演示）">
          <header className="panel-header">
            <h2>属性</h2>
            <span className="panel-header-actions">
              <span className="panel-count">增益</span>
            </span>
          </header>
          <div className="inspector-content">
            <div className="inspector-meta">
              <span className="cat-dot" style={{ background: mathColor }} aria-hidden="true" />
              <span className="inspector-type">增益</span>
              <span className="inspector-id">{block.id}</span>
            </div>
            <label className="field-row">
              <span className="field-label">名称</span>
              <span className="field-control">
                <input
                  className="field-input"
                  type="text"
                  value={name}
                  data-testid="tutorial-inspector-name"
                  onChange={(event) => setName(event.target.value)}
                />
              </span>
            </label>
            <section className="inspector-section-block">
              <h3>参数</h3>
              <label className="field-row">
                <span className="field-label">增益 K</span>
                <span className="field-control">
                  <input
                    className="field-input"
                    type="number"
                    step="0.1"
                    value={gainK}
                    data-testid="tutorial-inspector-k"
                    onChange={(event) => {
                      const parsed = Number(event.target.value)
                      if (Number.isFinite(parsed)) {
                        setGainK(parsed)
                      }
                    }}
                  />
                </span>
              </label>
            </section>
            <section className="inspector-section-block">
              <h3>输入设定值</h3>
              <p className="field-help">
                端口未连接时使用这里的常数；连接导线后设定值自动停用，改用输入信号。
              </p>
              <label className="field-row">
                <span className="field-label">u</span>
                <span className="field-control">
                  <input
                    className="field-input"
                    type="number"
                    step="any"
                    placeholder="未设置"
                    value={inputText}
                    data-testid="tutorial-inspector-u"
                    onChange={(event) => setInputText(event.target.value)}
                  />
                </span>
              </label>
            </section>
            <section className="inspector-section-block">
              <h3>说明</h3>
              <p className="inspector-description">y = K·u。</p>
              <p className="field-help">端口：u → y</p>
            </section>
          </div>
        </aside>
      </div>
      <div className="tv-chip-row">
        <span className="tv-chip">
          <i className="tv-required-dot" aria-hidden="true" /> 红点：必需输入未连接且未填设定值
        </span>
        <span className="tv-chip">给输入 u 填常数 2，红点消失并显示端口常数</span>
        <span className="tv-chip">改 K 会立即改到节点参数上</span>
      </div>
      <p className="inspector-running">运行中：参数修改从下一 tick 生效；拓扑与触发已锁定。</p>
    </div>
  )
}

/* ── 第四步：运行与观察（真实引擎 + 真实练习链路） ───────── */

const DARK_CHANNEL_COLORS = ['#f2b94b', '#4ea8ff']
const LIGHT_CHANNEL_COLORS = ['#b77900', '#1669c9']

function buildScopePath(
  data: Float32Array,
  time: Float32Array,
  start: number,
  span: number,
  maxAbs: number,
): string {
  if (data.length === 0 || time.length === 0) {
    return ''
  }
  const points: string[] = []
  const stride = Math.max(1, Math.ceil(data.length / 400))
  for (let index = 0; index < data.length; index += stride) {
    const t = time[index] ?? 0
    const x = 10 + ((t - start) / span) * 500
    const value = data[index] ?? 0
    const y = 70 - (value / maxAbs) * 50
    points.push(`${points.length === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`)
  }
  return points.join(' ')
}

export function TutorialRunDemo() {
  const project = useMemo(() => createRunDemoProject(), [])
  const [simulation] = useState<Simulation>(() => compileDemoProject(project).simulation)
  const theme = useThemeStore((state) => state.theme)
  const channelColors = theme === 'light' ? LIGHT_CHANNEL_COLORS : DARK_CHANNEL_COLORS

  const [running, setRunning] = useState(false)
  const [tick, setTick] = useState(0)
  const [probe, setProbe] = useState<ProbeReading | null>(null)
  const [frame, setFrame] = useState<ScopeFrame | null>(null)

  const syncSnapshot = () => {
    setTick(simulation.tick)
    setProbe(simulation.getProbeReadings()[DEMO_IDS.probe] ?? null)
    setFrame(simulation.getScopeFrames().find((entry) => entry.scopeId === DEMO_IDS.scope) ?? null)
  }

  useEffect(() => {
    if (!running) {
      return
    }
    let last = performance.now()
    let carry = 0
    const timer = window.setInterval(() => {
      const now = performance.now()
      carry += ((now - last) / 1000) * project.global.tickRate
      last = now
      const steps = Math.min(4000, Math.floor(carry))
      if (steps <= 0) {
        return
      }
      carry -= steps
      simulation.advance(steps)
      setTick(simulation.tick)
      setProbe(simulation.getProbeReadings()[DEMO_IDS.probe] ?? null)
      setFrame(
        simulation.getScopeFrames().find((entry) => entry.scopeId === DEMO_IDS.scope) ?? null,
      )
    }, 40)
    return () => window.clearInterval(timer)
  }, [project.global.tickRate, running, simulation])

  const startOrPause = () => {
    if (running) {
      setRunning(false)
      return
    }
    setRunning(true)
  }

  const stepOnce = () => {
    setRunning(false)
    simulation.advance(1)
    syncSnapshot()
  }

  const resetSimulation = () => {
    setRunning(false)
    simulation.reset()
    syncSnapshot()
  }

  const scopeBlock = project.blocks.find((block) => block.id === DEMO_IDS.scope)
  const timeWindow =
    typeof scopeBlock?.params.timeWindow === 'number' ? scopeBlock.params.timeWindow : 0.04
  const time = frame?.time ?? new Float32Array(0)
  const ch1 = frame?.channels.find((channel) => channel.portId === 'ch1')?.data
  const ch2 = frame?.channels.find((channel) => channel.portId === 'ch2')?.data
  const hasWave = Boolean(frame && time.length > 0 && ch1 && ch2)
  let maxAbs = 0
  if (ch1 && ch2) {
    for (let index = 0; index < ch1.length; index += 1) {
      maxAbs = Math.max(maxAbs, Math.abs(ch1[index] ?? 0), Math.abs(ch2[index] ?? 0))
    }
  }
  maxAbs = Math.max(maxAbs, 0.1)
  const startTime = time.length > 0 ? time[0] : 0
  const span = time.length > 1 ? Math.max(1e-9, time[time.length - 1] - startTime) : timeWindow
  const path1 = hasWave && ch1 ? buildScopePath(ch1, time, startTime, span, maxAbs) : ''
  const path2 = hasWave && ch2 ? buildScopePath(ch2, time, startTime, span, maxAbs) : ''
  const timeMs = timeWindow * 1000

  return (
    <div className="tutorial-visual tv-run" data-testid="tutorial-run-demo">
      <div className="tv-run-side">
        <div className="transport tv-run-transport" role="group" aria-label="演示运行控制">
          <button
            className="btn btn-primary transport-toggle"
            type="button"
            aria-label={running ? '演示：暂停' : '演示：开始'}
            title={running ? '暂停（Space）' : '开始 / 继续（Space）'}
            onClick={startOrPause}
          >
            <span aria-hidden="true">{running ? '⏸' : '▶'}</span>
            {running ? '暂停' : '开始'}
          </button>
          <span className="transport-divider" aria-hidden="true" />
          <button
            className="btn"
            type="button"
            aria-label="演示：单步"
            title="单步执行 1 tick（S）"
            disabled={running}
            onClick={stepOnce}
          >
            <span aria-hidden="true">⏭</span>
            单步
          </button>
          <button
            className="btn"
            type="button"
            aria-label="演示：复位"
            title="复位仿真状态（R）"
            onClick={resetSimulation}
          >
            <span aria-hidden="true">⟲</span>
            复位
          </button>
        </div>
        <div className="tv-run-readout">
          <span>{running ? '运行中' : '已暂停'}</span>
          <span>
            tick <b>{tick}</b>
          </span>
          <span>
            时间 <b>{(tick / project.global.tickRate).toFixed(4)} s</b>
          </span>
          <span>
            <b>20,000</b> tick/s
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
        <div className="tv-run-probe">
          <TutorialBlockCard
            block={project.blocks.find((block) => block.id === DEMO_IDS.probe) as BlockInstance}
            blocks={project.blocks}
            connections={project.connections}
            probeReading={probe}
            onResetProbe={() => {
              simulation.resetProbeReading(DEMO_IDS.probe)
              syncSnapshot()
            }}
          />
        </div>
      </div>
      <div className="tv-scope-panel">
        <header className="tv-scope-head">
          <div className="tv-scope-channels">
            <span>
              <i
                className="channel-dot"
                style={{ background: channelColors[0] }}
                aria-hidden="true"
              />
              正弦信号源 · y
            </span>
            <span>
              <i
                className="channel-dot"
                style={{ background: channelColors[1] }}
                aria-hidden="true"
              />
              增益 ×2 · y
            </span>
          </div>
          <span className="tv-scope-meta">
            {hasWave ? (frame?.triggered ? '已触发' : 'Auto（未触发）') : '待采集'}
          </span>
        </header>
        <div className="tv-scope-plot">
          {hasWave ? (
            <svg viewBox="0 0 520 140" role="img" aria-label="示波器波形：正弦信号源与增益输出">
              <g className="tv-scope-grid" aria-hidden="true">
                <line x1="10" y1="20" x2="510" y2="20" />
                <line x1="10" y1="45" x2="510" y2="45" />
                <line x1="10" y1="70" x2="510" y2="70" />
                <line x1="10" y1="95" x2="510" y2="95" />
                <line x1="10" y1="120" x2="510" y2="120" />
                <line x1="110" y1="8" x2="110" y2="132" />
                <line x1="260" y1="8" x2="260" y2="132" />
                <line x1="410" y1="8" x2="410" y2="132" />
              </g>
              <path className="tv-scope-wave" d={path1} style={{ stroke: channelColors[0] }} />
              <path className="tv-scope-wave" d={path2} style={{ stroke: channelColors[1] }} />
            </svg>
          ) : (
            <span className="tv-scope-empty">运行仿真后在此显示波形</span>
          )}
        </div>
        <footer className="tv-scope-toolbar-mock">
          <span>显示 »</span>
          <span>触发 »</span>
          <span>游标 »</span>
          <span>测量与分析 »</span>
          <span>导出 »</span>
          <em>窗口 {timeMs.toFixed(0)} ms</em>
        </footer>
      </div>
    </div>
  )
}

/* ── 触发与作用域：真实引擎驱动的节点状态解剖 ────────────── */

const ANATOMY_MODES: { id: AnatomyMode; label: string }[] = [
  { id: 'active', label: '触发有效' },
  { id: 'frozen', label: '触发无效' },
  { id: 'root', label: '断开触发线' },
]

function anatomyCaption(mode: AnatomyMode, snapshot: TriggerDemoSnapshot): string {
  if (mode === 'root') {
    return `触发线断开：A 回到根作用域，每 tick 执行且没有 __done；B 也不再由 A 的 __done 触发。引擎读数：A.y = ${snapshot.aValue}，B.y = ${snapshot.bValue}。`
  }
  if (mode === 'frozen') {
    return `触发无效：A 冻结、不读取输入、数据输出保持；__done 无效，B 也冻结。引擎保持读数：A.y = ${snapshot.aValue}，B.y = ${snapshot.bValue}。`
  }
  return `触发有效：A 读取输入并执行，__done 有效并触发下游 B（同一 tick 顺序执行）。引擎读数：A.y = ${snapshot.aValue}，B.y = ${snapshot.bValue}。`
}

export function TutorialNodeAnatomy() {
  const [mode, setMode] = useState<AnatomyMode>('active')
  const demo = useMemo(() => createAnatomyDemoSimulation(mode), [mode])
  const blocks = demo.project.blocks
  const connections = demo.project.connections
  const snapshot = demo.snapshot
  const connectionKinds = useMemo(
    () => inferConnectionSignalKinds(blocks, connections, [], undefined, []),
    [blocks, connections],
  )
  const frozenIds = new Set(snapshot.frozenIds)
  const edges: TutorialEdgeSpec[] = connections.map((connection): TutorialEdgeSpec => {
    const kind: TutorialWireKind = connectionKinds.get(connection.id) ?? 'number'
    const isTriggerWire = kind === 'trigger'
    const active = mode === 'active' ? true : mode === 'frozen' ? false : !isTriggerWire
    return {
      id: connection.id,
      from: connection.from,
      to: connection.to,
      kind,
      active,
      dim: !active,
    }
  })

  const cardProps = (blockId: string) => {
    const block = blocks.find((entry) => entry.id === blockId)
    if (!block) {
      return null
    }
    return {
      block,
      blocks,
      connections,
      frozen: frozenIds.has(blockId),
    }
  }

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
        <span className="tv-anatomy-mode-note">
          {mode === 'active'
            ? '条件常量 = 1，触发线连接'
            : mode === 'frozen'
              ? '条件常量 = 0，触发线连接'
              : 'A 的 __trigger 已断开（下游 __done 连线随之清理）'}
        </span>
      </div>
      <div className="tutorial-demo-scroll">
        <TutorialMiniStage className="tv-anatomy-stage" edges={edges} style={{ height: 246 }}>
          {cardProps(DEMO_IDS.flag) && (
            <div className="tv-stage-node tv-anat-flag">
              <TutorialBlockCard {...cardProps(DEMO_IDS.flag)!} />
            </div>
          )}
          {cardProps(DEMO_IDS.trig) && (
            <div className="tv-stage-node tv-anat-trig">
              <TutorialBlockCard {...cardProps(DEMO_IDS.trig)!} />
            </div>
          )}
          {cardProps(DEMO_IDS.a) && (
            <div className="tv-stage-node tv-anat-a">
              <TutorialBlockCard {...cardProps(DEMO_IDS.a)!} />
            </div>
          )}
          {cardProps(DEMO_IDS.b) && (
            <div className="tv-stage-node tv-anat-b">
              <TutorialBlockCard {...cardProps(DEMO_IDS.b)!} />
            </div>
          )}
          <div className="tv-runtime-readout tv-anat-readout-a">
            <span>A.y</span>
            <b>{snapshot.aValue}</b>
            {mode === 'frozen' && <em>保持</em>}
          </div>
          <div className="tv-runtime-readout tv-anat-readout-b">
            <span>B.y</span>
            <b>{snapshot.bValue}</b>
            {mode === 'frozen' && <em>保持</em>}
          </div>
        </TutorialMiniStage>
      </div>
      <p className={`tv-anatomy-caption is-${mode}`}>{anatomyCaption(mode, snapshot)}</p>
      <div className="tv-anatomy-rules">
        <div className="tv-rule-card">
          <strong>触发源在「元件库 → 触发」</strong>
          <div className="tv-rule-chips">
            <span>周期触发</span>
            <span>启动触发</span>
            <span>边沿 / 电平触发</span>
            <span>触发转数据</span>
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
        <code>__done</code>{' '}
        只传递触发，属于同一作用域。冻结时节点跳过输入读取，数据输出保持、触发输出清零。
      </p>
    </div>
  )
}

/* ── 进阶：组件库 / 函数库（getter 属于函数库） ─────────── */

export function TutorialLibraryCards() {
  return (
    <div className="tutorial-visual tv-libraries" data-testid="tutorial-library-cards">
      <article className="tv-lib-card is-component">
        <header className="tv-lib-head">
          <span className="tv-lib-icon" aria-hidden="true">
            <svg viewBox="0 0 96 72">
              <rect x="8" y="40" width="34" height="24" rx="5" />
              <rect x="54" y="40" width="34" height="24" rx="5" />
              <rect x="31" y="8" width="34" height="24" rx="5" />
              <path d="M25 40V32h46v8M48 32V24" />
            </svg>
          </span>
          <div className="tv-lib-title">
            <strong>组件库</strong>
            <span>封装子图 · 可嵌套复用</span>
          </div>
          <span className="tv-lib-badge">内置 + 自定义</span>
        </header>
        <div className="tv-lib-mock">
          <div className="tv-lib-mock-actions">
            <span className="btn btn-small btn-primary">+ 新建空白组件</span>
            <span className="btn btn-small">导入组件库</span>
          </div>
          <div className="tv-lib-source-row">
            <span className="library-source-label">工程库 / 本地库</span>
            <span className="library-source-rule" aria-hidden="true" />
          </div>
          <div className="tv-lib-list">
            <div className="tv-lib-list-item">
              <span className="cat-dot" style={{ background: '#ff9f6b' }} aria-hidden="true" />
              用所选元件创建组件
              <em>多选后在右侧属性面板操作</em>
            </div>
            <div className="tv-lib-list-item">
              <span className="cat-dot" style={{ background: '#ff9f6b' }} aria-hidden="true" />
              新建空白组件 / 编辑内部图
              <em>可嵌套其他组件</em>
            </div>
            <div className="tv-lib-list-item">
              <span className="cat-dot" style={{ background: '#ff9f6b' }} aria-hidden="true" />
              保存到本地 / 导入导出组件库
              <em>工程库放在当前工程</em>
            </div>
          </div>
          <div className="tv-lib-source-row is-builtin">
            <span className="library-source-label">内置库</span>
            <span className="library-source-rule" aria-hidden="true" />
          </div>
          <div className="tv-lib-group-chips">
            <span>基础</span>
            <span>滤波</span>
            <span>测量</span>
            <span>功率级</span>
            <span>控制器</span>
          </div>
        </div>
        <p className="tv-lib-note">
          <b>组件库不只是内置算法积木</b>：内置电赛组件和自己创建的组件都在这里，按库分组、可折叠。
        </p>
      </article>

      <article className="tv-lib-card is-function">
        <header className="tv-lib-head">
          <span className="tv-lib-icon" aria-hidden="true">
            <svg viewBox="0 0 96 72">
              <rect x="10" y="10" width="76" height="52" rx="8" />
              <path d="M24 24h18M24 36h28M24 48h14" />
              <circle cx="68" cy="38" r="10" />
              <path d="M63 38l4 4 7-8" />
            </svg>
          </span>
          <div className="tv-lib-title">
            <strong>函数库</strong>
            <span>面向对象函数对象 · 内置算法优先用它</span>
          </div>
          <span className="tv-lib-badge">内置 + 自定义</span>
        </header>
        <div className="tv-lib-mock">
          <div className="tv-lib-mock-actions">
            <span className="btn btn-small btn-primary">+ 新建函数对象</span>
            <span className="btn btn-small">导入 .js / .json</span>
          </div>
          <div className="tv-fn-module">
            <div className="tv-fn-module-head">
              <span>PID 控制器</span>
              <em>工程库 / 本地库可新建、导入，编辑内置会另存为本地副本</em>
            </div>
            <div className="tv-fn-hooks">
              <div className="tv-fn-hook">
                <span className="tv-fn-hook-badge">init</span>
                <span>初始化钩子</span>
                <em>自动调用 · 非画布节点</em>
              </div>
              <div className="tv-fn-hook is-getter">
                <span className="tv-fn-hook-badge is-getter">getter</span>
                <span>特殊只读节点</span>
                <em>勾选输出字段</em>
              </div>
            </div>
            <div className="tv-fn-methods">
              <span className="tv-fn-methods-label">普通方法</span>
              <span>更新</span>
              <em>2→1</em>
              <span>复位</span>
              <em>0→1</em>
            </div>
          </div>
        </div>
        <p className="tv-lib-note">
          <b>函数库也可以完全自定义</b>：新建或导入自己的函数对象；<code>getter</code>{' '}
          是函数对象模块的特殊固定钩子 / 只读节点，<b>属于函数库内部</b>
          ，不是与组件库、函数库并列的第三类库。
        </p>
      </article>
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
  { num: 2, title: '触发与作用域', text: '触发传递 · 冻结保持 · __done 传递' },
  { num: 3, title: '信号、图层与反馈', text: '三种线色 · 输入设定值 · 数据反馈回边' },
  { num: 4, title: '函数对象与 getter', text: 'init · 方法 · 只读 getter 字段' },
  { num: 5, title: '组件与复用', text: '选区建组件 · 编辑器 · 作用域继承' },
  { num: 6, title: '进阶', text: '项目库总览 · 示例库 · 快捷键' },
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
