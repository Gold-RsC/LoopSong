import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react'
import { useEngineStore } from '../store/engineStore'
import { useLayoutStore } from '../store/layoutStore'
import { useProjectStore } from '../store/projectStore'
import { useTutorialStore } from '../store/tutorialStore'
import TutorialTriggerDemo from './TutorialTriggerDemo'
import {
  TutorialComponentCreateDemo,
  TutorialComponentEditDemo,
  TutorialComponentScopeDemo,
  TutorialCustomFunctionDemo,
  TutorialFeedbackDemo,
  TutorialFunctionObjectDemo,
  TutorialGetterDemo,
  TutorialInputSourceDemo,
  TutorialSignalLayersDemo,
} from './TutorialAdvancedVisuals'
import {
  TutorialConnectDemo,
  TutorialFinishBoard,
  TutorialFlowMap,
  TutorialInspectorDemo,
  TutorialLibraryCards,
  TutorialNodeAnatomy,
  TutorialPlaceDemo,
  TutorialRunDemo,
  TutorialShortcutBoard,
} from './TutorialVisuals'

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
  /** 章节末步或需要强调下一步名称时覆盖底部按钮文案。 */
  nextLabel?: string
}

interface TutorialChapter {
  id: string
  label: string
  steps: TutorialStep[]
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
  const [collapsed, setCollapsed] = useState(false)
  const [manualPosition, setManualPosition] = useState<{ left: number; top: number } | null>(null)
  const [dragging, setDragging] = useState(false)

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

  const chapters: TutorialChapter[] = [
    {
      id: 'basics',
      label: '快速上手',
      steps: [
        {
          id: 'welcome',
          title: '欢迎使用 LoopSong',
          body: (
            <>
              <p className="tutorial-lead">不用读说明书，跟着四个动作就能搭出第一个能跑的工程：</p>
              <TutorialFlowMap />
              <div className="tutorial-pill-row">
                <span className="tutorial-pill">不锁定界面</span>
                <span className="tutorial-pill">随时切换章节</span>
                <span className="tutorial-pill">任务可跳过，直接看下一步</span>
              </div>
              <div className="tutorial-practice-card">
                <div>
                  <strong>想直接看一个能跑的工程？</strong>
                  <p>已备好信号源、增益、数显笔和示波器，边看边试。</p>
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
          id: 'place',
          title: '第一步：从左侧放一个元件',
          target: '.library-panel',
          ensure: 'library',
          body: (
            <>
              <TutorialPlaceDemo />
              <div className="tutorial-caption-grid">
                <span>
                  <b>单击</b> 放到画布中央
                </span>
                <span>
                  <b>拖拽</b> 直接拖进画布
                </span>
                <span>
                  <b>搜索</b> 顶部搜索框按名称 / 类型筛选
                </span>
              </div>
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
          title: '第二步：把输出连到输入',
          target: '.canvas',
          body: (
            <>
              <TutorialConnectDemo />
              <div className="tutorial-caption-grid">
                <span>
                  <b>拖线</b> 输出手柄 → 输入端口
                </span>
                <span>
                  <b>点线</b> 点输出 → 点目标自动匹配空闲输入
                </span>
                <span>
                  <b>未接线</b> 右侧填常数设定值；一个输入只能接一条线
                </span>
              </div>
            </>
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
          title: '第三步：在右侧改参数',
          target: '.inspector',
          ensure: 'inspector',
          body: <TutorialInspectorDemo />,
          task: {
            id: 'select-block',
            label: '单击画布上的任意一个元件，查看它的属性。',
            practiceButton: true,
            isDone: (value) => value.selectedCount > 0,
          },
        },
        {
          id: 'run',
          title: '第四步：运行并观察结果',
          target: '.transport',
          ensure: 'scope-if-present',
          body: (
            <>
              <TutorialRunDemo />
              <div className="tutorial-caption-grid is-two">
                <span>
                  <b>示波器</b> 信号接 ch1，底部看波形（折叠点标题条展开）
                </span>
                <span>
                  <b>数显笔</b> 探针输入高阻并联，节点上直接读数
                </span>
              </div>
            </>
          ),
          task: {
            id: 'run-simulation',
            label: '点击顶部「开始」或「单步」，让 tick 前进。',
            practiceButton: true,
            isDone: (value) => value.running || value.tick > 0,
          },
        },
        {
          id: 'basics-done',
          title: '第一章完成：你已经会用了',
          nextLabel: '下一章：触发与作用域',
          body: (
            <>
              <TutorialFlowMap compact />
              <div className="tutorial-next-card">
                <div>
                  <strong>想直接练手？</strong>
                  <span>顶部「文件 → 打开示例库」，挑一个电赛搭法看看（会替换当前工程）。</span>
                </div>
                <span className="tutorial-next-badge">下一章：触发与作用域 →</span>
              </div>
            </>
          ),
        },
      ],
    },
    {
      id: 'trigger',
      label: '触发与作用域',
      steps: [
        {
          id: 'trigger-demo',
          title: '触发怎么传递：看一遍就会',
          body: (
            <>
              <p className="tutorial-lead">
                三种线各管一件事：<b>白线</b>传数值、<b>绿线</b>传 bool、<b>洋红线</b>
                决定执行与冻结。直接点着玩：
              </p>
              <TutorialTriggerDemo />
              <p className="tutorial-step-note">
                真实画布悬停只高亮所属作用域：<code>__done</code>{' '}
                只传递触发、不算新触发源；触发要当数值用，用 <code>triggerToData</code>。
              </p>
            </>
          ),
        },
        {
          id: 'trigger-blocks',
          title: '在画布上找触发元件',
          target: '.library-panel',
          ensure: 'library',
          nextLabel: '下一章：信号、图层与反馈',
          body: <TutorialNodeAnatomy />,
        },
      ],
    },
    {
      id: 'signals',
      label: '信号、图层与反馈',
      steps: [
        {
          id: 'signal-layers',
          title: '三种信号线：白 / 绿 / 洋红',
          target: '.flow-layer-controls',
          nextLabel: '下一步：没接线的输入',
          body: (
            <>
              <TutorialSignalLayersDemo />
              <p className="tutorial-step-note">
                线色由信号的实际来源与端口语义自动推导，不是手动指定的；三个流图层按钮可分别隐藏对应连线与端口。
              </p>
            </>
          ),
        },
        {
          id: 'input-values',
          title: '没接线的输入：用设定值',
          target: '.inspector',
          ensure: 'inspector',
          nextLabel: '下一步：反馈回边',
          body: <TutorialInputSourceDemo />,
        },
        {
          id: 'feedback',
          title: '反馈回边：数据延迟一拍，触发禁止成环',
          nextLabel: '下一章：函数对象与 getter',
          body: (
            <>
              <TutorialFeedbackDemo />
              <p className="tutorial-step-note">
                数据线与 bool 线允许反馈环：成环的回边自动读取上一 tick 快照（点划线 + 端口 z⁻¹
                徽标）；触发线只表达执行顺序，不允许回边成环。
              </p>
            </>
          ),
        },
      ],
    },
    {
      id: 'functions',
      label: '函数对象与 getter',
      steps: [
        {
          id: 'function-object',
          title: '函数对象：init + 普通方法 + getter',
          target: '.library-panel',
          ensure: 'library',
          nextLabel: '下一步：getter 节点',
          body: <TutorialFunctionObjectDemo />,
        },
        {
          id: 'getter-node',
          title: 'getter 节点：只读快照与字段选择',
          nextLabel: '下一步：自定义函数对象',
          body: <TutorialGetterDemo />,
        },
        {
          id: 'custom-function',
          title: '新建 / 导入你自己的函数对象',
          nextLabel: '下一章：组件与复用',
          body: <TutorialCustomFunctionDemo />,
        },
      ],
    },
    {
      id: 'components',
      label: '组件与复用',
      steps: [
        {
          id: 'component-create',
          title: '组件库：内置组件 + 自定义组件',
          target: '.library-panel',
          ensure: 'library',
          nextLabel: '下一步：组件编辑器',
          body: <TutorialComponentCreateDemo />,
        },
        {
          id: 'component-edit',
          title: '组件编辑器：接口、参数与嵌套',
          nextLabel: '下一步：组件触发作用域',
          body: <TutorialComponentEditDemo />,
        },
        {
          id: 'component-scope',
          title: '组件触发作用域：外层冻结，内部全冻结',
          nextLabel: '下一章：进阶',
          body: <TutorialComponentScopeDemo />,
        },
      ],
    },
    {
      id: 'advanced',
      label: '进阶',
      steps: [
        {
          id: 'libraries',
          title: '组件库与函数库：内置内容与自定义',
          target: '.library-panel',
          ensure: 'library',
          body: <TutorialLibraryCards />,
        },
        {
          id: 'more',
          title: '示例库、保存与快捷键',
          body: <TutorialShortcutBoard />,
        },
        {
          id: 'finish',
          title: '教程完成，开始搭建吧',
          body: (
            <>
              <p className="tutorial-lead">
                全部章节都走完了。可以直接开搭，或者载入练习工程热热身：
              </p>
              <TutorialFinishBoard onLoadPractice={onLoadPractice} />
              <p className="tutorial-lead tutorial-finish-note">
                随时可以点顶部「教程」或页脚「新手教程」重新打开本向导。
              </p>
            </>
          ),
        },
      ],
    },
  ]

  const chapterStarts: number[] = []
  let flatCount = 0
  for (const chapter of chapters) {
    chapterStarts.push(flatCount)
    flatCount += chapter.steps.length
  }
  const steps: TutorialStep[] = chapters.flatMap((chapter) => chapter.steps)

  const safeIndex = Math.min(Math.max(stepIndex, 0), steps.length - 1)
  const current = steps[safeIndex] as TutorialStep
  const lastStep = safeIndex === steps.length - 1
  let chapterIndex = 0
  for (let index = 0; index < chapters.length; index += 1) {
    if (safeIndex >= (chapterStarts[index] ?? 0)) {
      chapterIndex = index
    }
  }
  const currentChapter = chapters[chapterIndex] as TutorialChapter
  const stepInChapter = safeIndex - (chapterStarts[chapterIndex] ?? 0)
  const chapterEnd = stepInChapter === currentChapter.steps.length - 1
  const nextLabel = current.nextLabel ?? (chapterEnd && !lastStep ? '下一章' : '下一步')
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
        setCollapsed(false)
        setManualPosition(null)
        closeTutorial()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [closeTutorial, open])

  const cardRef = useRef<HTMLDivElement>(null)
  const [targetRect, setTargetRect] = useState<Rect | null>(null)
  const [cardSize, setCardSize] = useState({ width: 790, height: 420 })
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
  const clampedManual = manualPosition
    ? {
        left: clamp(
          manualPosition.left,
          VIEWPORT_MARGIN,
          viewport.width - cardSize.width - VIEWPORT_MARGIN,
        ),
        top: clamp(
          manualPosition.top,
          VIEWPORT_MARGIN,
          viewport.height - cardSize.height - VIEWPORT_MARGIN,
        ),
      }
    : null
  const cardStyle: CSSProperties = clampedManual
    ? clampedManual
    : highlighted && targetRect
      ? cardPosition(targetRect, cardSize, viewport)
      : {}
  const centered = !highlighted && !clampedManual

  const resetPanel = () => {
    setCollapsed(false)
    setManualPosition(null)
  }

  const handleHeaderPointerDown = (event: ReactPointerEvent<HTMLElement>) => {
    if (event.button !== 0 || (event.target as HTMLElement).closest('button')) {
      return
    }
    const card = cardRef.current
    if (!card) {
      return
    }
    const rect = card.getBoundingClientRect()
    const start = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originX: rect.left,
      originY: rect.top,
    }
    setDragging(true)
    const handleMove = (moveEvent: PointerEvent) => {
      if (moveEvent.pointerId !== start.pointerId) {
        return
      }
      setManualPosition({
        left: start.originX + moveEvent.clientX - start.startX,
        top: start.originY + moveEvent.clientY - start.startY,
      })
    }
    const handleUp = (upEvent: PointerEvent) => {
      if (upEvent.pointerId !== start.pointerId) {
        return
      }
      window.removeEventListener('pointermove', handleMove)
      window.removeEventListener('pointerup', handleUp)
      setDragging(false)
      setManualPosition((current) => {
        if (!current) {
          return current
        }
        const element = cardRef.current
        return {
          left: clamp(
            current.left,
            VIEWPORT_MARGIN,
            window.innerWidth - (element?.offsetWidth ?? cardSize.width) - VIEWPORT_MARGIN,
          ),
          top: clamp(
            current.top,
            VIEWPORT_MARGIN,
            window.innerHeight - (element?.offsetHeight ?? cardSize.height) - VIEWPORT_MARGIN,
          ),
        }
      })
    }
    window.addEventListener('pointermove', handleMove)
    window.addEventListener('pointerup', handleUp)
  }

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
        className={`tutorial-card${centered ? ' is-centered' : ''}${collapsed ? ' is-collapsed' : ''}${
          dragging ? ' is-dragging' : ''
        }${clampedManual ? ' is-manual-position' : ''}`}
        style={cardStyle}
        role="dialog"
        aria-modal="false"
        aria-labelledby="tutorial-title"
        aria-label="新手教程"
        tabIndex={-1}
        data-testid="tutorial-card"
        data-tutorial-step={current.id}
      >
        <header
          className="tutorial-header"
          title="拖动标题栏可挪动教程；双击标题栏恢复自动位置"
          onPointerDown={handleHeaderPointerDown}
          onDoubleClick={() => setManualPosition(null)}
        >
          <div className="tutorial-heading">
            <span className="tutorial-kicker">新手教程</span>
            <span className="tutorial-chapter-current">
              第 {chapterIndex + 1} 章 · {currentChapter.label}
            </span>
            <span className="tutorial-progress">
              {stepInChapter + 1} / {currentChapter.steps.length}
            </span>
          </div>
          <div className="tutorial-header-actions">
            <button
              className="tutorial-collapse-btn"
              type="button"
              onClick={() => setCollapsed((value) => !value)}
              aria-label={collapsed ? '展开教程面板' : '收起教程面板'}
              title={collapsed ? '展开教程面板' : '收起面板，方便操作画布'}
            >
              {collapsed ? '展开' : '收起'}
            </button>
            <button
              className="icon-btn tutorial-close"
              type="button"
              onClick={() => {
                resetPanel()
                closeTutorial()
              }}
              aria-label="关闭新手教程"
              title="关闭教程（Esc）"
            >
              ✕
            </button>
          </div>
        </header>
        {!collapsed && (
          <>
            <nav className="tutorial-chapters" aria-label="教程章节">
              {chapters.map((chapter, index) => {
                const active = index === chapterIndex
                return (
                  <button
                    key={chapter.id}
                    type="button"
                    className={`tutorial-chapter-tab${active ? ' is-active' : ''}`}
                    aria-pressed={active}
                    onClick={() => goToStep(chapterStarts[index] ?? 0)}
                  >
                    <span className="tutorial-chapter-num" aria-hidden="true">
                      {index + 1}
                    </span>
                    {chapter.label}
                  </button>
                )
              })}
            </nav>
            <div className="tutorial-progress-track" aria-hidden="true">
              <span
                style={{
                  width: `${((stepInChapter + 1) / currentChapter.steps.length) * 100}%`,
                }}
              />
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
                      <button
                        className="tutorial-inline-btn"
                        type="button"
                        onClick={onLoadPractice}
                      >
                        没有现成工程？载入练习工程
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
            <footer className="tutorial-footer">
              <button
                className="btn btn-small tutorial-skip-btn"
                type="button"
                onClick={() => {
                  resetPanel()
                  closeTutorial()
                }}
              >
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
                  <button
                    className="btn btn-small btn-primary"
                    type="button"
                    onClick={() => {
                      resetPanel()
                      closeTutorial()
                    }}
                  >
                    完成
                  </button>
                ) : (
                  <button
                    className="btn btn-small btn-primary"
                    type="button"
                    onClick={() => goToStep(safeIndex + 1)}
                  >
                    {nextLabel}
                  </button>
                )}
              </div>
            </footer>
          </>
        )}
      </div>
    </>
  )
}
