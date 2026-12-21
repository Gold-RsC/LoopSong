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
import { getOrderPolicy, isFlatModeEnabled } from '../schema/project'
import { useEngineStore } from '../store/engineStore'
import { useLayoutStore } from '../store/layoutStore'
import { useProjectStore } from '../store/projectStore'
import { useTutorialStore } from '../store/tutorialStore'
import { useUiStore } from '../store/uiStore'
import { useViewStore, type LibraryTab } from '../store/viewStore'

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
  debugTick: number | null
  debugBlockId: string | null
  debugFrozen: boolean
  debugOutputs: Record<string, number> | null
  debugHasInternal: boolean
  conditionValue: number | null
  probeValue: number | null
  hiddenLayerCount: number
  editDepth: number
  hasOrderLessonEdge: boolean
  orderLayerVisible: boolean
  orderPolicy: string
  settingsDialogOpen: boolean
  settingsOrderPolicyDraft: string | null
  settingsFlatModeDraft: boolean | null
  systemSettingsOpen: boolean
  flatModeEnabled: boolean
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
  /** 进入该步骤时自动切换左侧库标签。 */
  libraryTab?: LibraryTab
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
  const showDataLayer = useViewStore((state) => state.showDataLayer)
  const showBoolLayer = useViewStore((state) => state.showBoolLayer)
  const showTriggerLayer = useViewStore((state) => state.showTriggerLayer)
  const showOrderLayer = useViewStore((state) => state.showOrderLayer)
  const projectSettingsOpen = useUiStore((state) => state.projectSettingsOpen)
  const projectSettingsOrderPolicyDraft = useUiStore(
    (state) => state.projectSettingsOrderPolicyDraft,
  )
  const projectSettingsFlatModeDraft = useUiStore(
    (state) => state.projectSettingsFlatModeDraft,
  )
  const systemSettingsOpen = useUiStore((state) => state.systemSettingsOpen)

  const conditionBlock = project.blocks.find((block) => block.id === 'condition')
  const rawCondition = conditionBlock?.params.value
  const debugStep = status.debugStep
  const snapshot: TutorialSnapshot = {
    blockCount: project.blocks.length,
    connectionCount: project.connections.length,
    selectedCount: selectedBlockIds.length,
    selectedBlockIds,
    tick: status.tick,
    running: status.running,
    debugStepActive: Boolean(debugStep),
    debugTick: debugStep?.tick ?? null,
    debugBlockId: debugStep?.blockId ?? null,
    debugFrozen: Boolean(debugStep?.frozen),
    debugOutputs: debugStep?.outputs ?? null,
    debugHasInternal: Boolean(
      debugStep &&
      (debugStep.blockId.includes('::') ||
        debugStep.executedBlockIds.some((id) => id.includes('::'))),
    ),
    conditionValue: typeof rawCondition === 'number' ? rawCondition : null,
    probeValue: status.probeReadings.probe?.value ?? null,
    hiddenLayerCount: [showDataLayer, showBoolLayer, showTriggerLayer].filter((visible) => !visible)
      .length,
    editDepth,
    hasOrderLessonEdge: (project.orderEdges ?? []).some(
      (edge) => edge.from === 'bump' && edge.to === 'peek',
    ),
    orderLayerVisible: showOrderLayer,
    orderPolicy: getOrderPolicy(project),
    settingsDialogOpen: projectSettingsOpen,
    settingsOrderPolicyDraft: projectSettingsOrderPolicyDraft,
    settingsFlatModeDraft: projectSettingsFlatModeDraft,
    systemSettingsOpen,
    flatModeEnabled: isFlatModeEnabled(project),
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
                <span className="tutorial-pill">拖动标题栏移动</span>
                <span className="tutorial-pill">双击标题栏复位</span>
                <span className="tutorial-pill">Esc 关闭</span>
              </div>
              <div className="tutorial-practice-card">
                <div>
                  <strong>先看一个能跑的工程</strong>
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
          title: '第一步：放一个元件',
          target: snapshot.blockCount > 0 ? '.canvas' : '.library-panel',
          ensure: 'library',
          libraryTab: 'blocks',
          body: (
            <p className="tutorial-lead">
              {snapshot.blockCount > 0
                ? '已放置元件：可在画布上拖动调整位置，或继续从左侧「元件库」添加其它元件；下一步把它们连起来。'
                : '在左侧「元件库」单击或拖入元件；顶部搜索可按名称筛选，画布上的元件可自由拖动。'}
            </p>
          ),
          task: {
            id: 'place-block',
            label: '从「元件库」单击或拖入一个元件。',
            practiceButton: true,
            isDone: (value) => value.blockCount > 0,
          },
        },
        {
          id: 'connect',
          title: '第二步：把输出连到输入',
          target: '.canvas',
          body: (
            <p className="tutorial-lead">
              {snapshot.connectionCount > 0
                ? '连线已创建：信号会沿连线在同一 tick 内按拓扑序传播；可以继续添加其它连线，然后进入下一步修改参数。'
                : '拖动右侧输出端口到左侧输入端口；也可以先点输出端口，再点目标节点自动接线。'}
            </p>
          ),
          task: {
            id: 'connect-nodes',
            label: '把两个元件连起来。',
            practiceButton: true,
            isDone: (value) => value.connectionCount > 0,
          },
        },
        {
          id: 'inspector',
          title: '第三步：在右侧改参数',
          target: snapshot.selectedCount > 0 ? '.inspector' : '.react-flow__node',
          ensure: 'inspector',
          body: (
            <p className="tutorial-lead">
              {snapshot.selectedCount > 0
                ? '已选中元件：在右侧修改它的名称、参数和输入设定值；带红点的输入必须接线或填写设定值。'
                : '先单击画布上的一个元件；选中后在右侧修改名称、参数和输入设定值，带红点的输入必须接线或填写设定值。'}
            </p>
          ),
          task: {
            id: 'select-block',
            label: '单击画布上的一个元件。',
            practiceButton: true,
            isDone: (value) => value.selectedCount > 0,
          },
        },
        {
          id: 'run',
          title: '第四步：运行观察',
          target: snapshot.running || snapshot.tick > 0 ? '.run-status' : '.transport',
          ensure: 'scope-if-present',
          keepVisible: ['.scope-panel'],
          body: (
            <>
              <p className="tutorial-lead">
                {snapshot.running || snapshot.tick > 0
                  ? '已开始运行 / 推进 tick：数显笔和示波器会实时刷新读数与波形；可继续运行、暂停或复位。'
                  : '顶部控制仿真；数显笔直接读数，示波器看波形。'}
              </p>
              <div className="tutorial-pill-row">
                <span className="tutorial-pill">Space 运行 / 暂停</span>
                <span className="tutorial-pill">S 单步</span>
                <span className="tutorial-pill">Shift+S 调试单步</span>
                <span className="tutorial-pill">R 复位</span>
              </div>
            </>
          ),
          task: {
            id: 'run-simulation',
            label: '点击「开始」或「单步」，让 tick 前进。',
            practiceButton: true,
            isDone: (value) => value.running || value.tick > 0,
          },
        },

        {
          id: 'project-settings',
          title: '工程设置：全局参数与模式',
          target: snapshot.settingsDialogOpen
            ? '.modal[aria-labelledby="settings-title"] .modal-body'
            : '.toolbar-project',
          body: snapshot.settingsDialogOpen ? (
            <>
              <p className="tutorial-lead">
                工程设置控制整个工程：工程名称、tickRate（仿真节拍）、运行模式（实时 / 尽快）、扁平模式（组件展开为可交互内部结构）与执行顺序判定（松判 / 严判）。
              </p>
              <p className="tutorial-lead">
                修改后点击底部「应用」生效；稍后讲组件时会在这里开启扁平模式，讲执行顺序时会在这里切换严判。查看后可点击「取消」或右上角关闭弹窗。
              </p>
            </>
          ) : (
            <p className="tutorial-lead">
              工程设置控制整个工程的基础参数与行为：点击顶部工程名打开「工程设置」，查看工程名称、tickRate、运行模式、扁平模式与执行顺序判定。
            </p>
          ),
          task: {
            id: 'open-project-settings',
            label: snapshot.settingsDialogOpen
              ? '已打开工程设置，查看后可关闭弹窗继续下一步。'
              : '点击顶部工程名打开「工程设置」。',
            isDone: (value) => value.settingsDialogOpen,
          },
        },
        {
          id: 'system-settings',
          title: '系统设置：界面与操作偏好',
          target: snapshot.settingsDialogOpen
            ? '.modal[aria-labelledby="settings-title"] .modal-footer .btn:not(.btn-primary)'
            : snapshot.systemSettingsOpen
              ? '.modal[aria-labelledby="system-settings-title"] .modal-body'
              : '[data-toolbar-menu="设置"]',
          body: snapshot.settingsDialogOpen ? (
            <p className="tutorial-lead">
              先点击「取消」或右上角关闭「工程设置」弹窗，再从顶部「设置」菜单进入「系统设置」。
            </p>
          ) : snapshot.systemSettingsOpen ? (
            <>
              <p className="tutorial-lead">
                系统设置控制界面与操作偏好：界面主题（暗色 / 亮色）、连线样式（正交避障 / 原始曲线）、画布与交互（点阵网格、网格吸附、小地图、减少动态效果、滚轮缩放、刷新前提醒）、工作区布局预设，以及「文件与本地数据」（自动草稿与本地数据管理）。
              </p>
              <p className="tutorial-lead">
                修改后点击「应用」生效；查看后可点击「取消」或右上角关闭弹窗，再点下一步完成第一章。
              </p>
            </>
          ) : (
            <p className="tutorial-lead">
              系统设置只影响当前浏览器的界面与操作偏好：点击顶部「设置」，在下拉菜单中选择「系统设置」。
            </p>
          ),
          task: {
            id: 'open-system-settings',
            label: snapshot.settingsDialogOpen
              ? '先关闭工程设置弹窗，再点击顶部「设置」→「系统设置」。'
              : snapshot.systemSettingsOpen
                ? '已打开系统设置，查看后可关闭弹窗继续下一步。'
                : '点击顶部「设置」→「系统设置」打开系统设置。',
            isDone: (value) => value.systemSettingsOpen,
          },
        },
        {
          id: 'basics-done',
          title: '第一章完成：保存、示例与编辑',
          nextLabel: '下一章：触发与作用域',
          body: (
            <>
              <p className="tutorial-lead">
                <b>Ctrl+S</b> 保存工程，<b>Ctrl+O</b> 打开工程；
                <b>文件 → 打开示例库</b> 可载入现成案例。
              </p>
              <p className="tutorial-lead">
                编辑快捷键：Ctrl+Z / Ctrl+Shift+Z 撤销重做，Ctrl+D 复制，Delete 删除，Ctrl+Shift+L
                自动布局。
              </p>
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
          title: '调试单步：按拓扑序执行',
          lesson: 'trigger',
          target: snapshot.debugStepActive ? '.canvas-debug-bar' : '.debug-step-btn',
          body: (
            <p className="tutorial-lead">
              {snapshot.debugStepActive
                ? '已进入调试单步：当前执行块高亮，端口显示输出值；下一步点浮条「下一块」继续走完本 tick。'
                : '点「调试单步」（Shift+S）或画布里的「下一块」：每次只执行一个块，当前块高亮，端口显示输出值。'}
            </p>
          ),
          task: {
            id: 'trigger-debug',
            label: '点「调试单步」执行一个块。',
            isDone: (value) => value.debugStepActive,
          },
        },
        {
          id: 'trigger-chain',
          title: '触发接力：A 的触发完成触发 B',
          lesson: 'trigger',
          target: '.canvas-debug-bar',
          body: (
            <p className="tutorial-lead">
              {snapshot.tick > 0
                ? '本 tick 已走完：A 被触发后累加为 1，其「触发完成」再触发 B，B 也累加为 1；tick 前进到 1。'
                : '继续点「下一块」走完本 tick：A 被触发后累加为 1，其「触发完成」再触发 B，B 也累加为 1；最后一块执行完 tick 才前进。'}
            </p>
          ),
          task: {
            id: 'trigger-chain',
            label: '继续点「下一块」，直到 tick 前进到 1。',
            isDone: (value) => value.debugStepActive && value.tick > 0,
          },
        },
        {
          id: 'trigger-zero',
          title: '让触发源停发',
          lesson: 'trigger',
          target:
            snapshot.conditionValue === 0
              ? '.inspector'
              : snapshot.selectedBlockIds.includes('condition')
                ? '.inspector input[type="number"]'
                : '.flow-node[data-block-id="condition"]',
          ensure: 'inspector',
          body: (
            <p className="tutorial-lead">
              {snapshot.conditionValue === 0
                ? '数值已改为 0：下一步点「调试单步」验证触发输出变 0 后的跳过行为。'
                : snapshot.selectedBlockIds.includes('condition')
                  ? '右侧已显示「条件」的参数：把「数值」改为 0。'
                  : '先单击画布上的「条件」元件，准备在右侧把数值改为 0。'}
            </p>
          ),
          task: {
            id: 'trigger-condition-zero',
            label: '把「条件」的数值改为 0。',
            isDone: (value) => value.conditionValue === 0,
          },
        },
        {
          id: 'trigger-zero-step',
          title: '触发输出变 0',
          lesson: 'trigger',
          target:
            snapshot.debugStepActive && snapshot.debugBlockId === 'trigger'
              ? '.canvas-debug-bar'
              : '.debug-step-btn',
          body: (
            <p className="tutorial-lead">
              {snapshot.debugStepActive && snapshot.debugBlockId === 'trigger'
                ? '触发源已执行：触发输出变为 0；下一步继续点「下一块」观察 A、B 跳过。'
                : '点一次「调试单步」：触发源执行，触发输出变为 0。'}
            </p>
          ),
          task: {
            id: 'trigger-zero-step',
            label: '点「调试单步」执行触发源，看到触发输出 = 0。',
            isDone: (value) =>
              value.debugTick === 1 &&
              ((value.debugBlockId === 'trigger' && value.debugOutputs?.trig === 0) ||
                value.debugFrozen),
          },
        },
        {
          id: 'trigger-skip',
          title: '触发为 0：跳过且不读取',
          lesson: 'trigger',
          target: '.canvas-debug-bar',
          body: (
            <p className="tutorial-lead">
              {snapshot.debugFrozen
                ? '已看到跳过效果：节点变灰虚线并标「跳过 · 不读取」，输出保持 1，触发输出与「触发完成」清零；可继续点「下一块」查看其它节点。'
                : '再点「下一块」到 A、B：节点变灰虚线并标「跳过 · 不读取」，输出保持 1，触发输出与「触发完成」清零。'}
            </p>
          ),
          task: {
            id: 'trigger-skip',
            label: '点「下一块」到 A 或 B，看到「跳过」标记。',
            isDone: (value) =>
              value.debugTick === 1 &&
              value.debugFrozen &&
              (value.debugBlockId === 'a' || value.debugBlockId === 'b'),
          },
        },
        {
          id: 'trigger-scope',
          title: '作用域与恢复',
          lesson: 'trigger',
          target: '.flow-layer-controls',
          nextLabel: '下一章：信号与反馈',
          body: (
            <>
              <p className="tutorial-lead">
                确保底部「触发流层」显示，悬停 A 或 B：整条作用域一起高亮，入口左侧竖条为触发品红。
              </p>
              <p className="tutorial-lead">
                「触发完成」只传递触发、不算触发源；把「条件」改回 1 并点「复位」即可恢复。
              </p>
            </>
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
          body: (
            <>
              <p className="tutorial-lead">
                白线传数值，绿线传 bool，洋红线传触发，颜色由来源自动推导。
              </p>
              <p className="tutorial-lead">
                {snapshot.hiddenLayerCount > 0
                  ? '已隐藏信号层：再次点击对应层开关即可恢复显示；顺序层单独控制顺序连线与句柄。'
                  : '底部各层开关可分别隐藏对应端口与连线；触发当数值用时接「触发转数据」。'}
              </p>
            </>
          ),
          task: {
            id: 'toggle-signal-layer',
            label: '点底部任意一个层开关，隐藏对应信号层。',
            isDone: (value) => value.hiddenLayerCount > 0,
          },
        },
        {
          id: 'feedback',
          title: '反馈回边：自动延迟一拍',
          lesson: 'feedback',
          target: '.flow-node[data-block-id="sum"]',
          nextLabel: '下一章：组件与复用',
          body: (
            <>
              <p className="tutorial-lead">
                {snapshot.debugStepActive || snapshot.tick > 0
                  ? '已推进仿真：累加每 tick 加 1，数显笔同步读数。'
                  : '点「调试单步」或「单步」：累加每 tick 加 1，数显笔同步读数。'}
              </p>
              <p className="tutorial-lead">
                累加.y 回到输入 b 是数据反馈回边，自动延迟一拍（端口标 z⁻¹）；数据与 bool
                可成环，触发不可成环。
              </p>
            </>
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
      id: 'components',
      label: '组件与复用',
      steps: [
        {
          id: 'component-enter',
          title: '进入组件：查看内部',
          lesson: 'component',
          target:
            snapshot.editDepth > 0
              ? '.component-editor-card'
              : '.flow-node[data-block-id="comp"]',
          body: (
            <p className="tutorial-lead">
              {snapshot.editDepth > 0
                ? '已进入组件编辑器：内部是 输入 u → 增益 ×2 → 输出 y；下一步在组件编辑器顶部继续调试单步。'
                : '双击「放大组件」（或属性面板点「进入组件编辑」）：内部是 输入 u → 增益 ×2 → 输出 y。'}
            </p>
          ),
          task: {
            id: 'component-enter',
            label: '双击「放大组件」进入组件编辑器。',
            isDone: (value) => value.editDepth > 0,
          },
        },
        {
          id: 'component-debug',
          title: '组件内继续调试单步',
          lesson: 'component',
          target:
            snapshot.editDepth === 0
              ? '.flow-node[data-block-id="comp"]'
              : snapshot.debugStepActive
                ? '.component-editor-card [data-testid="canvas-debug-bar"]'
                : '.component-debug-step-btn',
          body: (
            <p className="tutorial-lead">
              {snapshot.editDepth === 0 && snapshot.probeValue === 4
                ? '已完成组件内部调试并返回顶层：数显笔读数为 4。'
                : snapshot.editDepth === 0
                  ? '先双击「放大组件」重新进入组件编辑器，再按下一步提示调试单步。'
                  : snapshot.debugStepActive
                    ? '调试单步进行中：继续点浮条「下一块」走完本 tick，数显笔最终为 4，再点「完成编辑」返回。'
                    : '在组件编辑器顶部点「调试单步」：内部块逐个高亮，输出值实时更新，数显笔最终为 4。'}
            </p>
          ),
          task: {
            id: 'component-debug',
            label: '在组件编辑器内点「调试单步」走完本 tick（数显笔为 4），再点「完成编辑」返回。',
            isDone: (value) =>
              value.debugStepActive &&
              value.debugHasInternal &&
              value.editDepth === 0 &&
              value.probeValue === 4,
          },
        },
        {
          id: 'component-flat',
          title: '扁平模式：把组件当分组展开',
          lesson: 'component',
          target:
            snapshot.flatModeEnabled && !snapshot.settingsDialogOpen
              ? '.flow-node[data-block-id="comp"]'
              : snapshot.settingsDialogOpen
                ? snapshot.settingsFlatModeDraft === true
                  ? '.modal[role="dialog"] .modal-footer .btn-primary'
                  : 'input[aria-label="扁平模式"]'
                : '.toolbar-project',
          body:
            snapshot.flatModeEnabled && !snapshot.settingsDialogOpen ? (
              <>
                <p className="tutorial-lead">
                  扁平模式已开启：组件以轻量虚线框展开，内部「输入 u → 增益 ×2 → 输出 y」直接显示且可选中、拖动、连线，并在属性面板编辑内部块。
                </p>
                <p className="tutorial-lead">
                  组件框本身就是分组区域，不会与其它元件或其它扁平组件框重叠；嵌套组件会递归展开。
                </p>
              </>
            ) : snapshot.settingsDialogOpen && snapshot.settingsFlatModeDraft === true ? (
              <p className="tutorial-lead">
                已勾选「扁平模式」：点击弹窗底部 <b>应用</b>，组件会以扁平框展开显示内部结构。
              </p>
            ) : snapshot.settingsDialogOpen ? (
              <p className="tutorial-lead">
                工程设置已打开：勾选 <b>扁平模式</b>，开启后组件像分组一样直接展开显示内部结构。
              </p>
            ) : (
              <p className="tutorial-lead">
                扁平模式让组件像分组一样直接展开显示可交互的内部结构：点击顶部工程名打开「工程设置」，勾选「扁平模式」并应用。
              </p>
            ),
          task: {
            id: 'component-flat-mode',
            label:
              snapshot.flatModeEnabled && !snapshot.settingsDialogOpen
                ? '扁平模式已生效，查看展开后的组件内部结构。'
                : snapshot.settingsDialogOpen && snapshot.settingsFlatModeDraft === true
                  ? '点击弹窗底部「应用」开启扁平模式。'
                  : snapshot.settingsDialogOpen
                    ? '在工程设置中勾选「扁平模式」。'
                    : '点击顶部工程名打开「工程设置」，准备开启扁平模式。',
            isDone: (value) => value.flatModeEnabled && !value.settingsDialogOpen,
          },
        },
        {
          id: 'component-library',
          title: '组件库：内置与自定义',
          lesson: 'component',
          target: '.library-panel',
          ensure: 'library',
          libraryTab: 'components',
          nextLabel: '下一章：函数对象与 getter',
          body: (
            <>
              <p className="tutorial-lead">
                左侧「组件库」分内置库 / 工程库 /
                本地库：多选元件后在右侧点「用所选元件创建组件」，也可 「+
                新建空白组件」「导入组件库」。
              </p>
              <p className="tutorial-lead">
                组件可嵌套；「保存到本地」会递归包含嵌套依赖，导出可在「文件 →
                导出组件与函数库…」中选择组件和函数。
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
          title: '对象式函数：共享实例状态',
          lesson: 'getter',
          target: '.library-panel',
          ensure: 'library',
          libraryTab: 'functions',
          body: (
            <>
              <p className="tutorial-lead">
                函数库里是对象式函数：init 在创建或复位时调用一次，普通方法（如 PID
                的「更新」）每次被触发时调用。
              </p>
              <p className="tutorial-lead">
                同一实例（#default）的方法共享对象内部变量；getter 就是读取这些变量的只读节点。
              </p>
            </>
          ),
        },
        {
          id: 'function-getter',
          title: 'getter：提取对象变量',
          lesson: 'getter',
          target: snapshot.selectedBlockIds.includes('getter')
            ? '.inspector-getter-section'
            : '.flow-node[data-block-id="getter"]',
          ensure: 'inspector',
          body: (
            <>
              <p className="tutorial-lead">
                {snapshot.selectedBlockIds.includes('getter')
                  ? '右侧已显示 getter 字段：勾选或取消需要输出的字段（如 output、previousError），节点端口会随之增减。'
                  : '先单击画布里的「PID 控制器 · 读取状态」，选中后在右侧勾选输出字段（如 output、previousError）。'}
              </p>
              <p className="tutorial-lead">
                点「调试单步」先执行「更新」再执行 getter，两者共享实例 #default；getter
                只读快照，不改状态。
              </p>
            </>
          ),
          task: {
            id: 'select-getter',
            label: '单击画布中的 getter 节点（读取状态）。',
            isDone: (value) => value.selectedBlockIds.includes('getter'),
          },
        },
        {
          id: 'function-custom',
          title: '自定义函数对象',
          lesson: 'getter',
          target: '.library-panel',
          ensure: 'library',
          libraryTab: 'functions',
          nextLabel: '下一章：执行顺序与顺序层',
          body: (
            <>
              <p className="tutorial-lead">
                函数库分内置与自定义：点「+ 新建函数对象」或「导入 .js / .json」添加自己的函数对象。
              </p>
              <p className="tutorial-lead">
                编辑内置函数会另存为本地副本；「导出」生成 .functions.json。
              </p>
            </>
          ),
        },
      ],
    },
    {
      id: 'order',
      label: '执行顺序与顺序层',
      steps: [
        {
          id: 'order-layer',
          title: '顺序层：独立于信号与触发的排序',
          lesson: 'order',
          target: '.flow-layer-controls',
          body: (
            <>
              <p className="tutorial-lead">
                「累加 · bump」和「读取 · peek」共享同一个函数实例 #shared，但两者没有数据连线或触发关系。
                数据 / 触发依赖已经能确定先后时无需顺序连线；只有必须同 tick
                先后、又没有因果关系的节点才需要补最少量顺序约束。
              </p>
              <p className="tutorial-lead">
                {snapshot.orderLayerVisible
                  ? '画布底部的「顺序层」开关控制所有顺序连线与节点两侧灰色顺序句柄的显示 / 隐藏，不影响数据流层、bool 层、触发流层与仿真语义。'
                  : '已隐藏顺序层与节点两侧的顺序句柄：再点一次底部「顺序层」开关恢复显示，然后进入下一步添加顺序约束。'}
              </p>
            </>
          ),
          task: {
            id: 'order-layer-hide',
            label: '点底部「顺序层」按钮隐藏顺序约束（下一节前再点一次恢复显示）。',
            isDone: (value) => !value.orderLayerVisible,
          },
        },
        {
          id: 'order-draw',
          title: '拖出顺序连线：bump 先于 peek',
          lesson: 'order',
          target: snapshot.hasOrderLessonEdge
            ? '.flow-edge-order'
            : '.flow-node[data-block-id="bump"]',
          body: snapshot.hasOrderLessonEdge ? (
            <>
              <p className="tutorial-lead">
                顺序连线已创建：方向箭头从「累加 · bump」指向「读取 · peek」，表示同一 tick 内 bump 先执行、peek 后执行。
              </p>
              <p className="tutorial-lead">
                可点击选中后按 Delete 删除、Ctrl+Z 撤销；顺序层开关只控制显示。接下来用调试单步验证执行顺序。
              </p>
            </>
          ) : (
            <>
              <p className="tutorial-lead">
                确认「顺序层」已重新开启：所有图内元素（含组件、示波器、数显笔）左右两侧都会出现灰色小方柄。
                从「累加 · bump」右侧的顺序输出拖到「读取 · peek」左侧的顺序输入；也可以在选中节点后到右侧属性面板「执行顺序」添加。
                顺序线带方向箭头，从先执行的源节点指向后执行的目标节点；组件作为端点时按其内部全部块整体排序。
              </p>
              <p className="tutorial-lead">
                顺序连线只保证同一 tick 内先 bump 后 peek：不传数据、不占触发端口、不加入触发作用域，也不会因为上游冻结而连带冻结下游。需要门控冻结时仍用
                __done → __trigger；只需纯排序时用顺序连线。
              </p>
            </>
          ),
          task: {
            id: 'order-edge-created',
            label: '在 bump 与 peek 之间添加顺序约束（顺序层需可见）。',
            isDone: (value) => value.hasOrderLessonEdge,
          },
        },
        {
          id: 'order-debug',
          title: '调试单步验证顺序',
          lesson: 'order',
          target: snapshot.debugStepActive ? '.canvas-debug-bar' : '.debug-step-btn',
          body: (
            <p className="tutorial-lead">
              {snapshot.debugStepActive && snapshot.debugBlockId === 'bump'
                ? '已执行「累加 · bump」：点浮条「下一块」，下一步应执行「读取 · peek」并读到 1。'
                : snapshot.debugStepActive &&
                    snapshot.debugBlockId === 'peek' &&
                    snapshot.debugOutputs?.y === 1
                  ? '「读取 · peek」读到累加后的 1，顺序约束生效；点浮条「退出」结束调试单步。'
                  : snapshot.debugStepActive
                    ? '调试单步进行中：继续点浮条「下一块」，观察是否先执行 bump 再执行 peek。'
                    : '点「调试单步」执行第一个块：有顺序连线时应先执行「累加 · bump」，再点「下一块」到「读取 · peek」。'}
            </p>
          ),
          task: {
            id: 'order-debug-peek',
            label: '用「调试单步」走到「读取 · peek」执行，看到它输出 1。',
            isDone: (value) =>
              value.debugStepActive && value.debugBlockId === 'peek' && value.debugOutputs?.y === 1,
          },
        },
        {
          id: 'order-strict',
          title: '严判与松判：执行顺序确定性',
          lesson: 'order',
          target:
            snapshot.orderPolicy === 'strict' && !snapshot.settingsDialogOpen
              ? undefined
              : snapshot.settingsDialogOpen
                ? snapshot.settingsOrderPolicyDraft === 'strict'
                  ? '.modal[role="dialog"] .modal-footer .btn-primary'
                  : '[data-testid="order-policy-strict"]'
                : '.toolbar-project',
          body:
            snapshot.orderPolicy === 'strict' && !snapshot.settingsDialogOpen ? (
              <>
                <p className="tutorial-lead">
                  已选择「严判」并应用：本工程已补齐 bump → peek 顺序约束，因此严判通过。
                </p>
                <p className="tutorial-lead">
                  接下来可以点击选中顺序连线后按 Delete 删除它，观察诊断中的「严判失败」歧义报错，再按
                  Ctrl+Z 撤销删除恢复连线，报错随之消失。
                </p>
              </>
            ) : snapshot.settingsDialogOpen && snapshot.settingsOrderPolicyDraft === 'strict' ? (
              <>
                <p className="tutorial-lead">
                  已选中「严判」：点击弹窗底部 <b>应用</b> 按钮保存设置并关闭弹窗。
                </p>
                <p className="tutorial-lead">
                  应用后本工程会因已补齐 bump → peek 顺序约束而通过严判。
                </p>
              </>
            ) : snapshot.settingsDialogOpen ? (
              <>
                <p className="tutorial-lead">
                  工程设置已打开：在「执行顺序判定」中选择 <b>严判</b>。
                </p>
                <p className="tutorial-lead">
                  松判（默认）不要求唯一执行顺序，保留建模自由度；严判要求有效依赖产生唯一拓扑序，存在并列可执行节点会报错并提示补最少量顺序连线。
                </p>
              </>
            ) : (
              <p className="tutorial-lead">
                点击顶部工程名打开「工程设置」；打开后教程会继续指示在「执行顺序判定」中选择严判并点击应用。
              </p>
            ),
          task: {
            id: 'order-policy-strict',
            label:
              snapshot.orderPolicy === 'strict' && !snapshot.settingsDialogOpen
                ? '严判已应用，继续体验后面的顺序连线诊断。'
                : snapshot.settingsDialogOpen && snapshot.settingsOrderPolicyDraft === 'strict'
                  ? '点击弹窗底部「应用」使严判生效。'
                  : snapshot.settingsDialogOpen
                    ? '在弹窗的「执行顺序判定」选择「严判」。'
                    : '点击顶部工程名打开「工程设置」。',
            isDone: (value) => value.orderPolicy === 'strict' && !value.settingsDialogOpen,
          },
        },
        {
          id: 'finish',
          title: '教程完成，开始搭建吧',
          body: (
            <>
              <p className="tutorial-lead">
                六章完成。随时按 Ctrl+S 保存工程；顺序连线与 orderPolicy 会随工程 JSON
                一起保存 / 导入 / 导出。可从「设置 → 新手教程」或空白画布重新打开本教程。
              </p>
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
    if (current.libraryTab) {
      useViewStore.getState().setLibraryTab(current.libraryTab)
    }
  }, [current.ensure, current.id, current.libraryTab, open])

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
        const modal = document.querySelector<HTMLElement>('.modal[role="dialog"]')
        if (modal) {
          const bounds = modal.getBoundingClientRect()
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
