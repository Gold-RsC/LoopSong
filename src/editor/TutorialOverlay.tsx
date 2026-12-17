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
              <p className="tutorial-lead">
                这一章只讲最常用的四件事：<b>放元件 → 连线 → 改参数 → 运行</b>
                。做完就能搭出第一个能跑的工程。
              </p>
              <ul className="tutorial-list">
                <li>教程不会锁定界面；不想改工程可以直接点「下一步」。</li>
                <li>之后还有「触发与作用域」和「进阶」两章，随时可以从上方章节切换。</li>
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
          id: 'place',
          title: '第一步：从左侧放一个元件',
          target: '.library-panel',
          ensure: 'library',
          body: (
            <ul className="tutorial-list">
              <li>在左侧「元件库」找到需要的元件：信号源、数学、逻辑、示波器与数显笔等。</li>
              <li>单击元件会放到画布中央，也可以直接拖到画布上。</li>
              <li>内置分组默认收起，点击分组标题展开；顶部搜索框可以直接搜索。</li>
            </ul>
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
            <ul className="tutorial-list">
              <li>节点左侧是输入端口，右侧是输出端口；拖动输出手柄到输入端口即可连线。</li>
              <li>
                也可以先点一下输出手柄，再点目标节点，系统会自动连接到一个空闲且类型匹配的输入；要指定输入端口时请拖到对应端口。
              </li>
              <li>
                白线传数值，绿线传 bool（逻辑 0 /
                1），洋红线是触发（控制执行与冻结，第二章再讲）；连线颜色会提示允许的信号类型。
              </li>
              <li>
                必需输入未接线时，可以在右侧属性面板填写常数设定值；可选输入可以不接（通常按 0
                处理，个别元件会使用自己的默认参数）。一个输入只能接一条线。
              </li>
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
          title: '第三步：在右侧改参数',
          target: '.inspector',
          ensure: 'inspector',
          body: (
            <ul className="tutorial-list">
              <li>单击画布上的元件，右侧属性面板会显示它的名称、参数和输入设定值。</li>
              <li>带红点的输入是必需输入：必须接线，或直接填一个常数设定值。</li>
              <li>
                修改后移开焦点即可生效；运行中参数与设定值从下一 tick 生效，连线等拓扑修改需先暂停。
              </li>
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
          title: '第四步：运行并观察结果',
          target: '.transport',
          ensure: 'scope-if-present',
          body: (
            <ul className="tutorial-list">
              <li>
                顶部「开始」运行仿真，再点「暂停」停下；「单步」只走一个 tick，「复位」从头开始。
              </li>
              <li>快捷键：Space 开始 / 暂停，S 单步，R 复位。</li>
              <li>
                从「元件库 → 示波器」放入示波器并把信号接到 ch1
                等通道，底部面板会显示波形（若被折叠，点底部「示波器」标题条展开）；「数显笔」把探针输入
                u 高阻并联到信号上，可直接在节点上读数。
              </li>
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
          id: 'basics-done',
          title: '第一章完成：你已经会用了',
          nextLabel: '下一章：触发与作用域',
          body: (
            <ul className="tutorial-list">
              <li>
                基础操作就是这些：<b>放元件 → 连线 → 改参数 → 运行看结果</b>。
              </li>
              <li>
                想直接练手：顶部「文件 → 打开示例库」，载入一个示例工程看看（会替换当前工程）。
              </li>
              <li>
                接下来第二章用交互演示讲清楚「触发」如何从源头传递；不感兴趣也可以点上方章节跳到「进阶」。
              </li>
            </ul>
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
          target: '.flow-layer-controls',
          body: (
            <>
              <p className="tutorial-lead">
                白、绿、洋红三种线分别代表数值数据、bool
                逻辑和触发（决定执行、冻结与作用域顺序）。下面的演示可以直接点着玩：
              </p>
              <TutorialTriggerDemo />
              <p className="tutorial-lead tutorial-step-note">
                真实画布中，触发流层下悬停节点或触发连线只高亮它所属的作用域：`__done`
                只是传递触发，整条 `__done`
                链属于同一作用域；只有真实触发源的新触发输出才开启独立子作用域，高亮时不会带上父作用域、子作用域或作用域外的触发源；需要把触发当数值用时，用{' '}
                <code>triggerToData</code> 显式转成 0 / 1。
              </p>
            </>
          ),
        },
        {
          id: 'trigger-blocks',
          title: '在画布上找触发元件',
          target: '.library-panel',
          ensure: 'library',
          nextLabel: '下一章：库与更多功能',
          body: (
            <ul className="tutorial-list">
              <li>
                在左侧「元件库 → 触发」分类可以找到：周期触发、启动触发、边沿 /
                电平触发，以及触发转数据。
              </li>
              <li>
                把触发源接到元件的「触发」端口：触发信号有效（高电平）时元件执行；触发信号无效（低电平）时冻结、不读取输入、数据输出保持。注意：如果完全断开触发线，元件会回到根作用域、每个
                tick 都执行，而不是冻结。
              </li>
              <li>
                节点接入触发后右侧会出现「完成」输出（__done）：把上游的「完成」接到下游的「触发」，触发就能在同一
                tick
                内继续传递。注意「完成」只负责传递触发、属于同一作用域，并不是新的触发源；只有触发源元件或
                组件 / 函数返回的触发输出才是新的触发源。
              </li>
              <li>
                数据线与 bool
                线允许反馈环（回边自动延迟一拍）；触发线只表达执行作用域与顺序，不允许回边成环。
              </li>
            </ul>
          ),
        },
      ],
    },
    {
      id: 'advanced',
      label: '进阶',
      steps: [
        {
          id: 'libraries',
          title: '组件库与函数库：复用现成算法',
          target: '.library-panel',
          ensure: 'library',
          body: (
            <ul className="tutorial-list">
              <li>
                <b>组件库</b>
                ：封装好的电赛算法组件（控制器、测量、功率级等），可以直接放置、嵌套和复用。
              </li>
              <li>
                <b>函数库</b>：面向对象的函数对象；做内置算法时优先用函数库，节点更少、仿真更快。
              </li>
              <li>
                函数库里的特殊 getter
                节点可以读取内部状态（只读快照，不改变实例状态），在右侧属性面板勾选要输出的字段即可。
              </li>
            </ul>
          ),
        },
        {
          id: 'more',
          title: '示例库、保存与快捷键',
          body: (
            <ul className="tutorial-list">
              <li>
                <b>示例库</b>：顶部「文件 → 打开示例库」，内置多种电赛搭法，可直接载入学习或修改。
              </li>
              <li>
                <b>保存 / 加载</b>：Ctrl+S 导出工程 JSON，Ctrl+O 加载工程。
              </li>
              <li>
                <b>编辑</b>：Ctrl+Z / Ctrl+Shift+Z 撤销重做，Ctrl+D 复制，Ctrl+A 全选，Delete
                删除，Ctrl+Shift+L 自动布局。
              </li>
              <li>需要重新看教程时，点顶部「教程」或页脚「新手教程」即可。</li>
            </ul>
          ),
        },
        {
          id: 'finish',
          title: '教程完成，开始搭建吧',
          body: (
            <>
              <p className="tutorial-lead">
                你已经了解了 LoopSong 的基本操作、触发传递和常用库。现在可以：
              </p>
              <ul className="tutorial-list">
                <li>从左侧拖一个元件到画布，开始搭自己的第一个系统；</li>
                <li>打开示例库找一个相近的电赛搭法，在此基础上修改；</li>
                <li>或者关掉教程，继续刚才的工程。</li>
              </ul>
              <p className="tutorial-lead tutorial-finish-note">
                随时可以点顶部「教程」重新打开本向导。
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
            <span className="tutorial-chapter-current">
              第 {chapterIndex + 1} 章 · {currentChapter.label}
            </span>
            <span className="tutorial-progress">
              {stepInChapter + 1} / {currentChapter.steps.length}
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
                {nextLabel}
              </button>
            )}
          </div>
        </footer>
      </div>
    </>
  )
}
