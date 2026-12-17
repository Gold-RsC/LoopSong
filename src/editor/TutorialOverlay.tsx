import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react'
import { useEngineStore } from '../store/engineStore'
import { useLayoutStore } from '../store/layoutStore'
import { useProjectStore } from '../store/projectStore'
import { useTutorialStore } from '../store/tutorialStore'
import TutorialTriggerDemo from './TutorialTriggerDemo'

interface TutorialOverlayProps {
  onLoadPractice: () => void
}

interface TutorialSnapshot {
  blockCount: number
  connectionCount: number
  selectedCount: number
  tick: number
  running: boolean
}

interface TutorialTask {
  id: string
  label: string
  isDone: (snapshot: TutorialSnapshot) => boolean
  practiceButton?: boolean
}

interface TutorialStep {
  id: string
  title: string
  target?: string
  /** 进入该步骤时自动展开的面板，保证高亮区域可见。 */
  ensure?: 'library' | 'inspector' | 'scope-if-present'
  body: ReactNode
  task?: TutorialTask
}

interface Rect {
  left: number
  top: number
  right: number
  bottom: number
  width: number
  height: number
}

const CARD_GAP = 18
const VIEWPORT_MARGIN = 14

function sameRect(previous: Rect | null, next: Rect): boolean {
  if (!previous) {
    return false
  }
  return (
    Math.abs(previous.left - next.left) < 0.5 &&
    Math.abs(previous.top - next.top) < 0.5 &&
    Math.abs(previous.width - next.width) < 0.5 &&
    Math.abs(previous.height - next.height) < 0.5
  )
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max))
}

function cardPosition(
  target: Rect,
  card: { width: number; height: number },
  viewport: { width: number; height: number },
): { left: number; top: number } {
  const { width, height } = card
  const maxLeft = viewport.width - width - VIEWPORT_MARGIN
  const maxTop = viewport.height - height - VIEWPORT_MARGIN
  const centeredTop = (rect: Rect) =>
    clamp(rect.top + rect.height / 2 - height / 2, VIEWPORT_MARGIN, maxTop)
  if (target.right + CARD_GAP + width <= viewport.width - VIEWPORT_MARGIN) {
    return { left: target.right + CARD_GAP, top: centeredTop(target) }
  }
  if (target.left - CARD_GAP - width >= VIEWPORT_MARGIN) {
    return { left: target.left - CARD_GAP - width, top: centeredTop(target) }
  }
  if (target.bottom + CARD_GAP + height <= viewport.height - VIEWPORT_MARGIN) {
    return {
      left: clamp(target.left + target.width / 2 - width / 2, VIEWPORT_MARGIN, maxLeft),
      top: target.bottom + CARD_GAP,
    }
  }
  if (target.top - CARD_GAP - height >= VIEWPORT_MARGIN) {
    return {
      left: clamp(target.left + target.width / 2 - width / 2, VIEWPORT_MARGIN, maxLeft),
      top: target.top - CARD_GAP - height,
    }
  }
  return {
    left: clamp(viewport.width - width - 20, VIEWPORT_MARGIN, maxLeft),
    top: clamp(viewport.height - height - 20, VIEWPORT_MARGIN, maxTop),
  }
}

export default function TutorialOverlay({ onLoadPractice }: TutorialOverlayProps) {
  const open = useTutorialStore((state) => state.open)
  const stepIndex = useTutorialStore((state) => state.stepIndex)
  const completedTasks = useTutorialStore((state) => state.completedTasks)
  const closeTutorial = useTutorialStore((state) => state.closeTutorial)
  const goToStep = useTutorialStore((state) => state.goToStep)
  const markTaskCompleted = useTutorialStore((state) => state.markTaskCompleted)

  const project = useProjectStore((state) => state.project)
  const selectedBlockIds = useProjectStore((state) => state.selectedBlockIds)
  const status = useEngineStore((state) => state.status)
  const libraryCollapsed = useLayoutStore((state) => state.libraryCollapsed)
  const inspectorCollapsed = useLayoutStore((state) => state.inspectorCollapsed)
  const scopeCollapsed = useLayoutStore((state) => state.scopeCollapsed)

  const snapshot: TutorialSnapshot = {
    blockCount: project.blocks.length,
    connectionCount: project.connections.length,
    selectedCount: selectedBlockIds.length,
    tick: status.tick,
    running: status.running,
  }

  const steps: TutorialStep[] = [
    {
      id: 'welcome',
      title: '欢迎使用 LoopSong',
      body: (
        <>
          <p className="tutorial-lead">
            搭建一个控制系统只需要三步：<b>选元件 → 连线 → 运行看波形</b>
            。下面用几分钟带你认识界面， 并顺手完成几个可选的小练习。
          </p>
          <ul className="tutorial-list">
            <li>教程不会锁定界面，你可以随时直接操作左侧库、画布与顶部按钮。</li>
            <li>“动手试试”完成后会自动打勾；不想改工程也可以直接点「下一步」。</li>
            <li>随时点右上角 ✕ 或「跳过教程」退出，之后可从顶部「教程」再次打开。</li>
          </ul>
          <div className="tutorial-practice-card">
            <div>
              <strong>想直接看一个能跑的工程？</strong>
              <p>载入练习工程会自动放好信号源、增益、数显笔与示波器，方便边看边试。</p>
              <span className="tutorial-practice-note">会替换当前工程</span>
            </div>
            <button className="btn btn-small" type="button" onClick={onLoadPractice}>
              载入练习工程
            </button>
          </div>
        </>
      ),
    },
    {
      id: 'canvas',
      title: '中间是画布：元件与连线都在这里',
      target: '.canvas',
      body: (
        <ul className="tutorial-list">
          <li>左侧库里的元件单击会放到视口中央，也可以直接拖到画布上。</li>
          <li>节点左侧是输入端口，右侧是输出端口；拖动端口到另一个节点的端口即可连线。</li>
          <li>滚轮缩放、拖动空白处平移；右下角按钮可放大缩小或适配视图。</li>
          <li>顶部「编辑模式 / 调试模式 / 专注画布」可以一键调整面板布局。</li>
        </ul>
      ),
    },
    {
      id: 'library',
      title: '从左侧三座库找元件',
      target: '.library-panel',
      ensure: 'library',
      body: (
        <>
          <ul className="tutorial-list">
            <li>
              <b>元件库</b>：信号源、触发、数学 / 逻辑、示波器与数显笔等基础块。
            </li>
            <li>
              <b>组件库</b>：封装好的电赛算法组件（控制器、测量、功率级等），可整体复用与嵌套。
            </li>
            <li>
              <b>函数库</b>：面向对象函数对象；做内置算法时优先用函数库，运行更快；getter
              节点可以读取内部状态。
            </li>
            <li>内置分组默认收起，点击分组标题展开；顶部搜索框可直接搜索元件或方法。</li>
          </ul>
        </>
      ),
      task: {
        id: 'place-block',
        label: '在「元件库」中单击或拖入一个元件到画布。',
        practiceButton: true,
        isDone: (value) => value.blockCount > 0,
      },
    },
    {
      id: 'connect',
      title: '连线：把输出接到输入',
      target: '.canvas',
      body: (
        <ul className="tutorial-list">
          <li>
            连线颜色代表信号类型：<b>白色</b>是数值数据，<b>绿色</b>是 bool 逻辑，<b>洋红</b>
            是触发；端口颜色会提示允许连接的类型。
          </li>
          <li>拖动输出手柄到输入端口；也可以先点一下输出手柄，再点目标节点自动寻找空闲输入。</li>
          <li>输入端口未接线时可在右侧「输入设定值」填常数；连线后设定值自动停用。</li>
          <li>一个输入只能接一条线；需要汇合时用「求和」或逻辑元件。</li>
        </ul>
      ),
      task: {
        id: 'connect-nodes',
        label: '把两个元件连起来（拖动输出端口到输入端口，或先点输出端口再点目标节点）。',
        practiceButton: true,
        isDone: (value) => value.connectionCount > 0,
      },
    },
    {
      id: 'inspector',
      title: '右侧属性面板：改名称、参数与设定值',
      target: '.inspector',
      ensure: 'inspector',
      body: (
        <ul className="tutorial-list">
          <li>单击画布上的元件，这里会显示它的名称、参数和「输入设定值」。</li>
          <li>带红点的是必须连接的输入：可以接线，也可以直接填写设定值。</li>
          <li>常量源会自动折叠为 constexpr；普通元件在所有输入为常数时也可手动勾选。</li>
          <li>函数对象节点还能改实例 id 与初始化参数；getter 节点可勾选要输出的字段。</li>
        </ul>
      ),
      task: {
        id: 'select-block',
        label: '单击画布上的任意一个元件，查看它的属性。',
        practiceButton: true,
        isDone: (value) => value.selectedCount > 0,
      },
    },
    {
      id: 'run',
      title: '运行与观察：让仿真动起来',
      target: '.transport',
      ensure: 'scope-if-present',
      body: (
        <ul className="tutorial-list">
          <li>
            顶部运行控制：<b>开始 / 暂停</b>（Space）、<b>单步</b>（S）、<b>复位</b>（R）；
            状态区显示 tick、时间与实时 tps。
          </li>
          <li>
            从「元件库 →
            示波器」分类放入示波器并接上信号，底部面板会显示波形，支持游标、测量与导出。
          </li>
          <li>
            也可以放一个「数显笔」并到信号上，直接在节点上读取数值以及最小 / 最大 / 平均 / RMS。
          </li>
          <li>暂停后修改参数，再点「开始」即可继续观察变化；旧工程想从头来可以先「复位」。</li>
        </ul>
      ),
      task: {
        id: 'run-simulation',
        label: '点击顶部「开始」或「单步」，让 tick 前进。',
        practiceButton: true,
        isDone: (value) => value.running || value.tick > 0,
      },
    },
    {
      id: 'trigger',
      title: '三种流层与触发作用域',
      target: '.flow-layer-controls',
      body: (
        <>
          <p className="tutorial-lead">
            白、绿、洋红三种线不是装饰，分别代表数据、bool
            逻辑和触发作用域。下面这个小演示可以直接点着玩：
          </p>
          <TutorialTriggerDemo />
          <ul className="tutorial-list tutorial-list-compact">
            <li>
              <b>根作用域</b>：未接 <code>__trigger</code> 的元件每 tick 执行且没有{' '}
              <code>__done</code>；接入触发后，本 tick 实际执行时 <code>__done = 1</code>
              ，冻结时 <code>__done = 0</code> 且不读取输入、数据输出保持。
            </li>
            <li>
              <code>__done → 下游.__trigger</code> 让多个元件在同一 tick
              顺序执行（也可扇出到多个下游）；每个 <code>__trigger</code>{' '}
              只允许一个来源，触发依赖不能成环。真实画布中悬停节点或触发连线可高亮整条作用域。
            </li>
            <li>
              跨作用域组合条件用 bool 标志 + 逻辑运算 + <code>triggerOut</code>
              ；触发要参与数值运算时，用 <code>triggerToData</code> 显式转成 0 / 1。
            </li>
          </ul>
        </>
      ),
    },
    {
      id: 'finish',
      title: '开始搭建你的第一个系统',
      body: (
        <>
          <ul className="tutorial-list">
            <li>
              <b>常用快捷键</b>：Space 开始 / 暂停，S 单步，R 复位，Ctrl+Z / Ctrl+Shift+Z
              撤销重做，Ctrl+S 保存工程，Ctrl+O 加载工程，Ctrl+Shift+L 自动布局，Ctrl+D 复制，Ctrl+A
              全选，Delete 删除。
            </li>
            <li>
              <b>示例库</b>：顶部「文件 → 打开示例库」内置多种电赛搭法，可以直接载入学习或修改。
            </li>
            <li>
              <b>函数库优先</b>
              ：与内置组件能力等价时优先使用函数库，节点更少、仿真更快；需要查看封装结构时再用组件库。
            </li>
            <li>之后随时可以点顶部「教程」或页脚「新手教程」重新打开这份向导。</li>
          </ul>
          <p className="tutorial-lead tutorial-finish-note">
            准备好了吗？关掉教程，从左侧库拖入第一个元件试试看吧。
          </p>
        </>
      ),
    },
  ]

  const safeIndex = Math.min(Math.max(stepIndex, 0), steps.length - 1)
  const current = steps[safeIndex] as TutorialStep
  const lastStep = safeIndex === steps.length - 1
  const task = current.task
  const taskId = task?.id
  const taskDone = task ? Boolean(completedTasks[task.id] || task.isDone(snapshot)) : false

  useEffect(() => {
    if (!open || !taskId || !taskDone) {
      return
    }
    if (!completedTasks[taskId]) {
      markTaskCompleted(taskId)
    }
  }, [completedTasks, markTaskCompleted, open, taskDone, taskId])

  useEffect(() => {
    if (!open) {
      return
    }
    const ensure = current.ensure
    if (ensure === 'library') {
      useLayoutStore.getState().setLibraryCollapsed(false)
    } else if (ensure === 'inspector') {
      useLayoutStore.getState().setInspectorCollapsed(false)
    } else if (
      ensure === 'scope-if-present' &&
      useProjectStore.getState().project.blocks.some((entry) => entry.type === 'scope')
    ) {
      useLayoutStore.getState().setScopeCollapsed(false)
    }
  }, [current.ensure, current.id, open])

  useEffect(() => {
    if (!open) {
      return
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        closeTutorial()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [closeTutorial, open])

  const cardRef = useRef<HTMLDivElement>(null)
  const [targetRect, setTargetRect] = useState<Rect | null>(null)
  const [cardSize, setCardSize] = useState({ width: 380, height: 320 })
  const [viewport, setViewport] = useState(() => ({
    width: typeof window === 'undefined' ? 1600 : window.innerWidth,
    height: typeof window === 'undefined' ? 1000 : window.innerHeight,
  }))

  useEffect(() => {
    if (!open) {
      return
    }
    const targetSelector = current.target
    let frame = 0
    const measure = () => {
      window.cancelAnimationFrame(frame)
      frame = window.requestAnimationFrame(() => {
        if (!targetSelector) {
          setTargetRect(null)
          return
        }
        const element = document.querySelector<HTMLElement>(targetSelector)
        if (!element) {
          setTargetRect(null)
          return
        }
        const rect = element.getBoundingClientRect()
        const next: Rect = {
          left: rect.left,
          top: rect.top,
          right: rect.right,
          bottom: rect.bottom,
          width: rect.width,
          height: rect.height,
        }
        setTargetRect((previous) => (sameRect(previous, next) ? previous : next))
      })
    }
    measure()
    const interval = window.setInterval(measure, 300)
    window.addEventListener('resize', measure)
    return () => {
      window.cancelAnimationFrame(frame)
      window.clearInterval(interval)
      window.removeEventListener('resize', measure)
    }
  }, [
    current.id,
    current.target,
    inspectorCollapsed,
    libraryCollapsed,
    open,
    safeIndex,
    scopeCollapsed,
  ])

  useEffect(() => {
    if (!open) {
      return
    }
    let frame = 0
    const measureViewport = () => {
      window.cancelAnimationFrame(frame)
      frame = window.requestAnimationFrame(() => {
        setViewport((previous) => {
          const next = { width: window.innerWidth, height: window.innerHeight }
          return previous.width === next.width && previous.height === next.height ? previous : next
        })
      })
    }
    measureViewport()
    window.addEventListener('resize', measureViewport)
    return () => {
      window.cancelAnimationFrame(frame)
      window.removeEventListener('resize', measureViewport)
    }
  }, [open])

  useLayoutEffect(() => {
    if (!open) {
      return
    }
    const element = cardRef.current
    if (!element) {
      return
    }
    let frame = 0
    const measure = () => {
      window.cancelAnimationFrame(frame)
      frame = window.requestAnimationFrame(() => {
        const next = { width: element.offsetWidth, height: element.offsetHeight }
        setCardSize((previous) =>
          previous.width === next.width && previous.height === next.height ? previous : next,
        )
      })
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => {
      window.cancelAnimationFrame(frame)
      observer.disconnect()
    }
  }, [open, safeIndex, taskDone])

  useEffect(() => {
    if (!open) {
      return
    }
    cardRef.current?.focus({ preventScroll: true })
  }, [open])

  if (!open) {
    return null
  }

  const highlighted = Boolean(current.target && targetRect)
  const cardStyle: CSSProperties =
    highlighted && targetRect ? cardPosition(targetRect, cardSize, viewport) : {}

  return (
    <>
      {highlighted && targetRect && (
        <div
          className="tutorial-spotlight"
          aria-hidden="true"
          style={{
            left: targetRect.left - 8,
            top: targetRect.top - 8,
            width: targetRect.width + 16,
            height: targetRect.height + 16,
          }}
        />
      )}
      <div
        ref={cardRef}
        className={`tutorial-card${highlighted ? '' : ' is-centered'}`}
        style={cardStyle}
        role="dialog"
        aria-modal="false"
        aria-labelledby="tutorial-title"
        aria-label="新手教程"
        tabIndex={-1}
        data-testid="tutorial-card"
        data-tutorial-step={current.id}
      >
        <header className="tutorial-header">
          <div className="tutorial-heading">
            <span className="tutorial-kicker">新手教程</span>
            <span className="tutorial-progress">
              {safeIndex + 1} / {steps.length}
            </span>
          </div>
          <button
            className="icon-btn tutorial-close"
            type="button"
            onClick={closeTutorial}
            aria-label="关闭新手教程"
            title="关闭教程（Esc）"
          >
            ✕
          </button>
        </header>
        <div className="tutorial-progress-track" aria-hidden="true">
          <span style={{ width: `${((safeIndex + 1) / steps.length) * 100}%` }} />
        </div>
        <div className="tutorial-body">
          <h2 id="tutorial-title">{current.title}</h2>
          {current.body}
          {task && (
            <div
              className={`tutorial-task${taskDone ? ' is-done' : ''}`}
              data-testid="tutorial-task"
              data-task-id={task.id}
            >
              <span className="tutorial-task-mark" aria-hidden="true">
                {taskDone ? '✓' : '○'}
              </span>
              <div className="tutorial-task-copy">
                <strong>{taskDone ? '已完成' : '动手试试（可选）'}</strong>
                <p>{task.label}</p>
                {task.practiceButton && !taskDone && (
                  <button className="tutorial-inline-btn" type="button" onClick={onLoadPractice}>
                    没有现成工程？载入练习工程
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
        <footer className="tutorial-footer">
          <button className="btn btn-small tutorial-skip-btn" type="button" onClick={closeTutorial}>
            {lastStep ? '关闭' : '跳过教程'}
          </button>
          <div className="tutorial-nav">
            <button
              className="btn btn-small"
              type="button"
              disabled={safeIndex === 0}
              onClick={() => goToStep(safeIndex - 1)}
            >
              上一步
            </button>
            {lastStep ? (
              <button className="btn btn-small btn-primary" type="button" onClick={closeTutorial}>
                完成
              </button>
            ) : (
              <button
                className="btn btn-small btn-primary"
                type="button"
                onClick={() => goToStep(safeIndex + 1)}
              >
                下一步
              </button>
            )}
          </div>
        </footer>
      </div>
    </>
  )
}
