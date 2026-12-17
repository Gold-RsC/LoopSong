import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react'
import type { TutorialLessonId } from '../examples/tutorialLessons'
import { useEngineStore } from '../store/engineStore'
import { useLayoutStore } from '../store/layoutStore'
import { useProjectStore } from '../store/projectStore'
import { useTutorialStore } from '../store/tutorialStore'

interface TutorialOverlayProps {
  onLoadPractice: () => void
  onLoadLesson: (lessonId: TutorialLessonId) => void
}

interface TutorialSnapshot {
  blockCount: number
  connectionCount: number
  selectedCount: number
  selectedBlockIds: string[]
  tick: number
  running: boolean
  debugStepActive: boolean
  editDepth: number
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
  /** 进入该步骤时载入的真实画布演示工程；同工程连续步骤不重复载入。 */
  lesson?: TutorialLessonId
  /** 卡片定位时额外避开的区域（例如示波器面板）。 */
  keepVisible?: string[]
  body: ReactNode
  task?: TutorialTask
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

const VIEWPORT_MARGIN = 12

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max))
}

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

function toRect(rect: DOMRect): Rect {
  return {
    left: rect.left,
    top: rect.top,
    right: rect.right,
    bottom: rect.bottom,
    width: rect.width,
    height: rect.height,
  }
}

function overlapArea(a: Rect, b: Rect): number {
  const width = Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left))
  const height = Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top))
  return width * height
}

function sameRectList(previous: Rect[], next: Rect[]): boolean {
  if (previous.length !== next.length) {
    return false
  }
  return next.every((rect, index) => sameRect(previous[index] ?? null, rect))
}

function positionCard(
  card: { width: number; height: number },
  viewport: { width: number; height: number },
  target: Rect | null,
  obstacles: Rect[],
): { left: number; top: number } {
  const maxLeft = Math.max(VIEWPORT_MARGIN, viewport.width - card.width - VIEWPORT_MARGIN)
  const maxTop = Math.max(VIEWPORT_MARGIN, viewport.height - card.height - VIEWPORT_MARGIN)
  const centerLeft = clamp((viewport.width - card.width) / 2, VIEWPORT_MARGIN, maxLeft)
  const centerTop = clamp((viewport.height - card.height) / 2, VIEWPORT_MARGIN, maxTop)
  const candidates: Array<{ left: number; top: number }> = [
    { left: maxLeft, top: maxTop },
    { left: VIEWPORT_MARGIN, top: maxTop },
    { left: maxLeft, top: VIEWPORT_MARGIN },
    { left: VIEWPORT_MARGIN, top: VIEWPORT_MARGIN },
    { left: centerLeft, top: maxTop },
    { left: centerLeft, top: VIEWPORT_MARGIN },
    { left: maxLeft, top: centerTop },
    { left: VIEWPORT_MARGIN, top: centerTop },
  ]
  let best = candidates[0] as { left: number; top: number }
  let bestScore = Number.POSITIVE_INFINITY
  for (const candidate of candidates) {
    const rect: Rect = {
      left: candidate.left,
      top: candidate.top,
      right: candidate.left + card.width,
      bottom: candidate.top + card.height,
      width: card.width,
      height: card.height,
    }
    let score = 0
    if (target) {
      score += overlapArea(rect, target) * 50
    }
    for (const obstacle of obstacles) {
      score += overlapArea(rect, obstacle)
    }
    // 轻微偏好右下角，位置更稳定。
    score += Math.abs(candidate.left - maxLeft) * 0.02 + Math.abs(candidate.top - maxTop) * 0.02
    if (score < bestScore) {
      bestScore = score
      best = candidate
    }
  }
  return best
}

export default function TutorialOverlay({ onLoadPractice, onLoadLesson }: TutorialOverlayProps) {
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
  const editDepth = useProjectStore((state) => state.editStack.length)
  const status = useEngineStore((state) => state.status)
  const libraryCollapsed = useLayoutStore((state) => state.libraryCollapsed)
  const inspectorCollapsed = useLayoutStore((state) => state.inspectorCollapsed)
  const scopeCollapsed = useLayoutStore((state) => state.scopeCollapsed)

  const snapshot: TutorialSnapshot = {
    blockCount: project.blocks.length,
    connectionCount: project.connections.length,
    selectedCount: selectedBlockIds.length,
    selectedBlockIds,
    tick: status.tick,
    running: status.running,
    debugStepActive: Boolean(status.debugStep),
    editDepth,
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
                四步完成第一个工程：<b>放元件 → 连线 → 改参数 → 运行</b>。
              </p>
              <div className="tutorial-pill-row">
                <span className="tutorial-pill">拖动标题栏可移动</span>
                <span className="tutorial-pill">可收起面板</span>
                <span className="tutorial-pill">Esc 关闭</span>
              </div>
              <div className="tutorial-practice-card">
                <div>
                  <strong>直接看一个能跑的工程</strong>
                  <p>信号源 → 增益 → 数显笔 / 示波器。</p>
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
              <li>在左侧「元件库」单击元件，放到画布中央；或直接拖到画布上。</li>
              <li>顶部搜索框可按名称或类型筛选。</li>
              <li>画布上的元件可以拖动位置。</li>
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
              <li>
                拖动右侧输出端口到左侧输入端口；也可以先点输出端口，再点目标节点自动匹配输入。
              </li>
              <li>白线传数值，绿线传 bool，洋红线传触发。</li>
              <li>必需输入未接线时，可在右侧属性面板填写输入设定值。</li>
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
              <li>单击画布上的元件，右侧属性面板显示名称、参数和输入设定值。</li>
              <li>带红点的输入必须接线，或填写常数设定值。</li>
              <li>参数修改后移开焦点生效；运行中修改从下一 tick 生效，改连线需先暂停。</li>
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
          keepVisible: ['.scope-panel'],
          body: (
            <ul className="tutorial-list">
              <li>顶部「开始」运行仿真，再点「暂停」停下；「单步」走 1 tick，「复位」从头开始。</li>
              <li>快捷键：Space 开始 / 暂停，S 单步，R 复位。</li>
              <li>示波器接入通道看波形；数显笔探针并联到节点直接读数。</li>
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
            <>
              <p className="tutorial-lead">
                基础操作就是：<b>放元件 → 连线 → 改参数 → 运行</b>。
              </p>
              <div className="tutorial-next-card">
                <div>
                  <strong>想找现成工程练习</strong>
                  <span>顶部「文件 → 打开示例库」，载入一个电赛搭法。</span>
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
          id: 'trigger-debug',
          title: '触发传递：用调试单步逐块看',
          lesson: 'trigger',
          target: '.debug-step-btn',
          body: (
            <ul className="tutorial-list">
              <li>点顶部「调试单步」，每次按拓扑序执行当前 tick 的一个元件。</li>
              <li>当前元件会高亮，端口旁显示最新输出值；执行完最后一块后 tick 前进 1。</li>
              <li>先执行触发源，再执行 A、B；A 的「完成」有效后才会触发 B。</li>
              <li>画布可正常拖动节点和连线，也可以点画布里的「下一块」。</li>
            </ul>
          ),
          task: {
            id: 'trigger-debug',
            label: '点击顶部「调试单步」执行至少一块。',
            isDone: (value) => value.debugStepActive,
          },
        },
        {
          id: 'trigger-freeze',
          title: '冻结与作用域',
          lesson: 'trigger',
          target: '.inspector',
          ensure: 'inspector',
          nextLabel: '下一章：信号与反馈',
          body: (
            <ul className="tutorial-list">
              <li>单击「条件」，在右侧把数值从 1 改成 0；点「复位」后再用「调试单步」逐块执行。</li>
              <li>触发源不再发出触发：A 冻结、不读取输入、输出保持；B 也随之冻结。</li>
              <li>把条件改回 1 即可恢复。打开「触发流层」，悬停 A 或 B 高亮同一作用域。</li>
              <li>「完成」只传递触发，不算新的触发源。</li>
            </ul>
          ),
        },
      ],
    },
    {
      id: 'signals',
      label: '信号与反馈',
      steps: [
        {
          id: 'signal-layers',
          title: '三种信号线：白 / 绿 / 洋红',
          lesson: 'signals',
          target: '.flow-layer-controls',
          nextLabel: '下一步：反馈回边',
          body: (
            <ul className="tutorial-list">
              <li>白线传数值，绿线传 bool，洋红线传触发；颜色由信号来源自动决定。</li>
              <li>点画布底部「数据流层 / bool层 / 触发流层」，分别隐藏对应连线与端口。</li>
              <li>把触发当数值用时，使用「触发转数据」triggerToData。</li>
            </ul>
          ),
        },
        {
          id: 'feedback',
          title: '数据反馈回边：延迟一拍',
          lesson: 'feedback',
          target: '.flow-node[data-block-id="sum"]',
          nextLabel: '下一章：函数对象与 getter',
          body: (
            <ul className="tutorial-list">
              <li>点顶部「调试单步」或「单步」：累加节点的输出每 tick 递增 1。</li>
              <li>累加.y 回到输入 b 的连线是数据反馈回边，自动延迟一拍，端口旁标有 z⁻¹。</li>
              <li>数据与 bool 线允许反馈环；触发线不允许成环。</li>
            </ul>
          ),
          task: {
            id: 'feedback-step',
            label: '点「调试单步」或「单步」推进仿真。',
            isDone: (value) => value.debugStepActive || value.tick > 0,
          },
        },
      ],
    },
    {
      id: 'functions',
      label: '函数对象与 getter',
      steps: [
        {
          id: 'function-getter',
          title: 'getter 节点：只读快照与字段',
          lesson: 'getter',
          target: '.inspector',
          ensure: 'inspector',
          nextLabel: '下一步：自定义函数对象',
          body: (
            <ul className="tutorial-list">
              <li>单击画布里的「PID 控制器 · 读取状态」getter 节点。</li>
              <li>在右侧勾选或取消输出字段，节点输出端口会随之增减。</li>
              <li>点「调试单步」：先执行「更新」，再执行 getter；两者共享实例 #default。</li>
            </ul>
          ),
          task: {
            id: 'select-getter',
            label: '单击画布中的 getter 节点（读取状态）。',
            isDone: (value) => value.selectedBlockIds.includes('getter'),
          },
        },
        {
          id: 'function-custom',
          title: '新建 / 导入自定义函数对象',
          target: '.library-panel',
          ensure: 'library',
          nextLabel: '下一章：组件与复用',
          body: (
            <ul className="tutorial-list">
              <li>切到左侧「函数库」标签：内置函数对象按基础 / 滤波 / 测量 / 控制器等分组。</li>
              <li>点「+ 新建函数对象」或「导入 .js / .json」添加自己的函数对象。</li>
              <li>编辑内置函数对象保存时会自动创建本地副本；导出可生成 .functions.json。</li>
              <li>getter 是函数库中函数对象的特殊只读节点，不是单独的库。</li>
            </ul>
          ),
        },
      ],
    },
    {
      id: 'components',
      label: '组件与复用',
      steps: [
        {
          id: 'component-enter',
          title: '进入组件编辑器',
          lesson: 'component',
          nextLabel: '下一步：创建自定义组件',
          body: (
            <ul className="tutorial-list">
              <li>双击画布中的「放大组件」，或选中后在右侧属性面板点「进入组件编辑」。</li>
              <li>查看内部 输入 → 增益 ×2 → 输出；左侧可编辑输入 / 输出接口和参数。</li>
              <li>内部还能继续嵌套其他组件；点「完成编辑」或编辑器外部背景返回画布。</li>
              <li>回到画布点「调试单步」，数显笔读数会更新为 4。</li>
            </ul>
          ),
          task: {
            id: 'component-enter',
            label: '双击「放大组件」进入组件编辑器。',
            isDone: (value) => value.editDepth > 0,
          },
        },
        {
          id: 'component-create',
          title: '组件库与自定义组件',
          target: '.library-panel',
          ensure: 'library',
          nextLabel: '下一章：进阶',
          body: (
            <ul className="tutorial-list">
              <li>切到左侧「组件库」标签：组件按内置库 / 工程库 / 本地库分区，分组可折叠。</li>
              <li>
                在画布多选元件后，右侧属性面板点「用所选元件创建组件」；也可以「+
                新建空白组件」或「导入组件库」。
              </li>
              <li>
                点击组件主体可继续嵌套；编辑器里「保存到本地」「导出组件库」递归包含嵌套依赖。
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
          title: '组件库、函数库与 getter',
          target: '.library-panel',
          ensure: 'library',
          body: (
            <ul className="tutorial-list">
              <li>
                <b>组件库</b>：内置组件 + 自己创建的组件（工程库 / 本地库），可嵌套、导入、导出。
              </li>
              <li>
                <b>函数库</b>：内置函数对象 + 自定义函数对象；内置算法优先用函数库。
              </li>
              <li>
                <b>getter</b>：函数对象里的特殊只读节点，在右侧属性面板勾选输出字段。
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
                <b>示例库</b>：顶部「文件 → 打开示例库」。
              </li>
              <li>
                <b>保存 / 加载</b>：Ctrl+S 导出工程 JSON，Ctrl+O 加载工程。
              </li>
              <li>
                <b>编辑</b>：Ctrl+Z / Ctrl+Shift+Z 撤销重做，Ctrl+D 复制，Ctrl+A 全选，Delete
                删除，Ctrl+Shift+L 自动布局。
              </li>
              <li>
                <b>运行</b>：Space 开始 / 暂停，S 单步，Shift+S 调试单步，R 复位。
              </li>
              <li>重新打开教程：顶部「教程」或页脚「新手教程」。</li>
            </ul>
          ),
        },
        {
          id: 'finish',
          title: '教程完成，开始搭建吧',
          body: (
            <>
              <p className="tutorial-lead">全部章节完成。可以直接开始搭建自己的工程。</p>
              <div className="tutorial-practice-card">
                <div>
                  <strong>再练一遍</strong>
                  <p>载入练习工程：信号源 → 增益 → 数显笔 / 示波器。</p>
                  <span className="tutorial-practice-note">会替换当前工程</span>
                </div>
                <button className="btn btn-small" type="button" onClick={onLoadPractice}>
                  载入练习工程
                </button>
              </div>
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

  const lastLessonRef = useRef<TutorialLessonId | null>(null)
  useEffect(() => {
    if (!open) {
      lastLessonRef.current = null
      return
    }
    const lesson = current.lesson
    if (!lesson) {
      lastLessonRef.current = null
      return
    }
    if (lastLessonRef.current === lesson) {
      return
    }
    lastLessonRef.current = lesson
    onLoadLesson(lesson)
  }, [current.lesson, onLoadLesson, open, safeIndex])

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
  const [obstacles, setObstacles] = useState<Rect[]>([])
  const [cardSize, setCardSize] = useState({ width: 400, height: 280 })
  const [viewport, setViewport] = useState(() => ({
    width: typeof window === 'undefined' ? 1600 : window.innerWidth,
    height: typeof window === 'undefined' ? 1000 : window.innerHeight,
  }))

  useEffect(() => {
    if (!open) {
      return
    }
    const targetSelector = current.target
    const keepVisible = current.keepVisible ?? []
    let frame = 0
    const measure = () => {
      window.cancelAnimationFrame(frame)
      frame = window.requestAnimationFrame(() => {
        if (!targetSelector) {
          setTargetRect(null)
        } else {
          const element = document.querySelector<HTMLElement>(targetSelector)
          if (!element) {
            setTargetRect(null)
          } else {
            const rect = element.getBoundingClientRect()
            const next = toRect(rect)
            setTargetRect((previous) => (sameRect(previous, next) ? previous : next))
          }
        }
        const nextObstacles: Rect[] = []
        for (const node of document.querySelectorAll<HTMLElement>('.react-flow__node')) {
          const bounds = node.getBoundingClientRect()
          if (bounds.width > 0 && bounds.height > 0) {
            nextObstacles.push(toRect(bounds))
          }
        }
        for (const selector of keepVisible) {
          const element = document.querySelector<HTMLElement>(selector)
          if (!element) {
            continue
          }
          const bounds = element.getBoundingClientRect()
          if (bounds.width > 0 && bounds.height > 0) {
            nextObstacles.push(toRect(bounds))
          }
        }
        const debugBar = document.querySelector<HTMLElement>('.canvas-debug-bar')
        if (debugBar) {
          const bounds = debugBar.getBoundingClientRect()
          if (bounds.width > 0 && bounds.height > 0) {
            nextObstacles.push(toRect(bounds))
          }
        }
        setObstacles((previous) =>
          sameRectList(previous, nextObstacles) ? previous : nextObstacles,
        )
      })
    }
    measure()
    const interval = window.setInterval(measure, 250)
    window.addEventListener('resize', measure)
    return () => {
      window.cancelAnimationFrame(frame)
      window.clearInterval(interval)
      window.removeEventListener('resize', measure)
    }
  }, [
    current.id,
    current.keepVisible,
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
  }, [open, safeIndex, taskDone, collapsed])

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
  const cardStyle: CSSProperties =
    clampedManual ?? positionCard(cardSize, viewport, targetRect, obstacles)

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
      setManualPosition((currentPosition) => {
        if (!currentPosition) {
          return currentPosition
        }
        const element = cardRef.current
        return {
          left: clamp(
            currentPosition.left,
            VIEWPORT_MARGIN,
            window.innerWidth - (element?.offsetWidth ?? cardSize.width) - VIEWPORT_MARGIN,
          ),
          top: clamp(
            currentPosition.top,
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
        className={`tutorial-card${collapsed ? ' is-collapsed' : ''}${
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
          title="拖动标题栏移动面板；双击恢复自动位置"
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
              title={collapsed ? '展开教程面板' : '收起面板'}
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
                    <strong>{taskDone ? '已完成' : '动手试试'}</strong>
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
