import { useMemo, useState } from 'react'
import { inferConnectionSignalKinds } from '../components/signalTypes'
import type { Simulation } from '../engine/simulation'
import type { TriggerDemoSnapshot } from './tutorialDemos'
import {
  DEMO_IDS,
  createTriggerDemoProject,
  createTriggerDemoSimulation,
  readTriggerSnapshot,
} from './tutorialDemos'
import TutorialBlockCard from './TutorialBlockCard'
import TutorialMiniStage, { type TutorialEdgeSpec } from './TutorialMiniStage'

interface TriggerHint {
  title: string
  text: string
  action?: boolean
}

const TRIGGER_HINTS: TriggerHint[] = [
  {
    title: '触发源是作用域的起点',
    text: '「边沿 / 电平触发」设为电平模式（为 1 时持续触发），默认位于根作用域、不需要 __trigger；右侧 trig 输出发出触发，是这条作用域链的源头。',
  },
  {
    title: '把触发接到节点的 __trigger',
    text: '触发源的 trig 接到 A 的菱形「触发」输入（__trigger）后，A 进入这个触发作用域；接入触发后，A 右侧才会出现系统输出「完成」（__done）。',
  },
  {
    title: 'trigger → done → trigger 往下传',
    text: '触发有效时 A 执行；执行完成后，A 的「完成」输出（__done）接到 B 的「触发」输入（__trigger），同一 tick 内先 A 后 B。B 的 __done 还能继续接下游或扇出。',
  },
  {
    title: '触发源停止时，传递也会停止',
    text: '点「切到无触发」：条件常量从 1 变成 0，电平触发源不再发出触发；A 冻结、不读取输入、数据输出保持，没有完成信号，B 也收不到触发而冻结。恢复条件后整条链重新传递。注意：这只是停止发出触发，不是拔掉触发线——完全断开触发线会让元件回到根作用域、每 tick 都执行。',
    action: true,
  },
  {
    title: '作用域规则别混淆',
    text: '未接 __trigger 的根作用域节点每 tick 执行且没有 __done；每个 __trigger 只允许一个触发来源（不能汇合）；触发依赖不能成环。数据线与 bool 线可以形成反馈环（回边自动延迟一拍），触发线不行。真正开启新作用域的是触发源输出或组件 / 函数的 trigger 输出，__done 只传递触发、属于同一作用域；触发要参与数值计算时用 triggerToData 转成 0 / 1。',
  },
]

function formatValue(value: number): string {
  if (value === 0) {
    return '0'
  }
  if (!Number.isFinite(value)) {
    return '—'
  }
  return String(Number(value.toPrecision(4)))
}

/**
 * 新手教程中的交互式触发演示：
 * - 画面里的节点使用与真实画布相同的 BlockNode 样式、真实 blockDefinitions 与端口推导；
 * - 触发 / 冻结 / 数值保持全部来自真实 compileProject + Simulation 的执行结果；
 * - 三层信号可独立显隐，点击「下一步提示」逐步高亮对应元件与连线。
 */
export default function TutorialTriggerDemo() {
  const [initial] = useState<{ simulation: Simulation; snapshot: TriggerDemoSnapshot }>(() =>
    createTriggerDemoSimulation(true),
  )
  const simulation = initial.simulation
  const [triggerHigh, setTriggerHigh] = useState(true)
  const [snapshot, setSnapshot] = useState<TriggerDemoSnapshot>(initial.snapshot)
  const [showData, setShowData] = useState(true)
  const [showBool, setShowBool] = useState(true)
  const [showTrigger, setShowTrigger] = useState(true)
  const [hintIndex, setHintIndex] = useState(0)

  const staticProject = useMemo(() => createTriggerDemoProject(1), [])
  const displayBlocks = useMemo(
    () =>
      staticProject.blocks.map((block) =>
        block.id === DEMO_IDS.flag
          ? { ...block, params: { ...block.params, value: triggerHigh ? 1 : 0 } }
          : block,
      ),
    [staticProject.blocks, triggerHigh],
  )
  const connectionKinds = useMemo(
    () => inferConnectionSignalKinds(displayBlocks, staticProject.connections, [], undefined, []),
    [displayBlocks, staticProject.connections],
  )

  const hint = TRIGGER_HINTS[hintIndex] as TriggerHint
  const lastHint = hintIndex === TRIGGER_HINTS.length - 1
  const aFrozen = snapshot.frozenIds.includes(DEMO_IDS.a)
  const bFrozen = snapshot.frozenIds.includes(DEMO_IDS.b)
  const triggerActive = snapshot.trig >= 0.5 && !aFrozen

  const setTrigger = (nextHigh: boolean) => {
    if (nextHigh === triggerHigh) {
      return
    }
    simulation.updateParams(DEMO_IDS.flag, { value: nextHigh ? 1 : 0 })
    simulation.advance(1)
    setTriggerHigh(nextHigh)
    setSnapshot(readTriggerSnapshot(simulation))
  }

  const edges: TutorialEdgeSpec[] = staticProject.connections
    .map((connection): TutorialEdgeSpec | null => {
      const kind = connectionKinds.get(connection.id) ?? 'number'
      if (kind === 'number') {
        if (!showData) {
          return null
        }
        const intoA = connection.to.blockId === DEMO_IDS.a
        const fromA = connection.from.blockId === DEMO_IDS.a
        return {
          id: connection.id,
          from: connection.from,
          to: connection.to,
          kind,
          active: intoA ? !aFrozen : !(fromA && aFrozen) && !bFrozen,
          dim: intoA ? aFrozen : aFrozen || bFrozen,
          hintParts: fromA ? ['scope'] : [],
        }
      }
      if (kind === 'bool') {
        if (!showBool) {
          return null
        }
        return {
          id: connection.id,
          from: connection.from,
          to: connection.to,
          kind,
          hintParts: ['source'],
        }
      }
      if (!showTrigger) {
        return null
      }
      if (connection.to.blockId === DEMO_IDS.a) {
        return {
          id: connection.id,
          from: connection.from,
          to: connection.to,
          kind,
          active: triggerActive,
          dim: !triggerActive,
          hintParts: ['trigger-in', 'scope'],
        }
      }
      const doneActive = snapshot.aDone >= 0.5 && !bFrozen
      return {
        id: connection.id,
        from: connection.from,
        to: connection.to,
        kind,
        active: doneActive,
        dim: !doneActive,
        hintParts: ['done', 'scope'],
      }
    })
    .filter((edge): edge is TutorialEdgeSpec => Boolean(edge))

  const stageClass = [
    'tv-trigger-stage',
    showData ? '' : 'canvas-hide-data-layer',
    showBool ? '' : 'canvas-hide-bool-layer',
    showTrigger ? '' : 'canvas-hide-trigger-layer',
  ]
    .filter(Boolean)
    .join(' ')

  const cardProps = (blockId: string) => {
    const block = displayBlocks.find((entry) => entry.id === blockId)
    if (!block) {
      return null
    }
    return {
      block,
      blocks: displayBlocks,
      connections: staticProject.connections,
      frozen: snapshot.frozenIds.includes(blockId),
    }
  }

  const statusText = aFrozen
    ? `触发无效（条件 = ${triggerHigh ? 1 : 0}）：A 冻结，不读取输入、数据输出保持；没有完成信号，B 也冻结。引擎读数：A.y 保持 ${formatValue(snapshot.aValue)}，B.y 保持 ${formatValue(snapshot.bValue)}。`
    : `触发有效（条件 = ${triggerHigh ? 1 : 0}）：触发源 → A 执行 → A 的「完成」（__done）触发 B；同一 tick 内顺序执行。引擎读数：A.y = ${formatValue(snapshot.aValue)}，B.y = ${formatValue(snapshot.bValue)}。`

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
          title="点击把条件常量在 1 / 0 之间切换，观察真实引擎里的触发、冻结与数据保持"
          onClick={() => setTrigger(!triggerHigh)}
        >
          <span className="tutorial-trigger-indicator" aria-hidden="true" />
          {triggerHigh ? '触发源：发出触发' : '触发源：不发出触发'}
        </button>
      </div>

      <div className="tutorial-demo-main">
        <div className="tutorial-demo-scroll">
          <TutorialMiniStage className={stageClass} edges={edges} style={{ height: 300 }}>
            {cardProps(DEMO_IDS.flag) && (
              <div className="tv-stage-node tv-trig-flag">
                <TutorialBlockCard {...cardProps(DEMO_IDS.flag)!} hintParts={['source']} />
              </div>
            )}
            {cardProps(DEMO_IDS.data) && (
              <div className="tv-stage-node tv-trig-data">
                <TutorialBlockCard {...cardProps(DEMO_IDS.data)!} />
              </div>
            )}
            {cardProps(DEMO_IDS.trig) && (
              <div className="tv-stage-node tv-trig-source">
                <TutorialBlockCard {...cardProps(DEMO_IDS.trig)!} hintParts={['source', 'scope']} />
              </div>
            )}
            {cardProps(DEMO_IDS.a) && (
              <div className="tv-stage-node tv-trig-a">
                <TutorialBlockCard
                  {...cardProps(DEMO_IDS.a)!}
                  hintParts={['trigger-in', 'done', 'scope']}
                />
              </div>
            )}
            {cardProps(DEMO_IDS.b) && (
              <div className="tv-stage-node tv-trig-b">
                <TutorialBlockCard {...cardProps(DEMO_IDS.b)!} hintParts={['done', 'scope']} />
              </div>
            )}
            <div className="tv-runtime-readout tv-trig-readout-a">
              <span>A.y</span>
              <b>{formatValue(snapshot.aValue)}</b>
              {aFrozen && <em>保持</em>}
            </div>
            <div className="tv-runtime-readout tv-trig-readout-b">
              <span>B.y</span>
              <b>{formatValue(snapshot.bValue)}</b>
              {bFrozen && <em>保持</em>}
            </div>
          </TutorialMiniStage>
        </div>

        <aside className="tutorial-demo-side">
          <div className={`tutorial-demo-status${aFrozen ? ' is-frozen' : ''}`} role="status">
            {statusText}
            {snapshot.aDone >= 0.5 && !bFrozen && (
              <span className="tutorial-demo-status-flow"> A.__done → B.__trigger</span>
            )}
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
                  onClick={() => setTrigger(!triggerHigh)}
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
            演示里的节点外观、连线颜色和数值都由真实引擎与真实元件定义驱动；点上方图层按钮可按层隐藏信号，
            点「触发源」开关可切换条件常量 1 / 0。
          </p>
        </aside>
      </div>
    </div>
  )
}
