import { useMemo, useState } from 'react'
import { inferConnectionSignalKinds } from '../components/signalTypes'
import { detectFeedbackEdges } from './feedbackEdges'
import type { ComponentDefinition, FunctionModuleDefinition } from '../schema/project'
import TutorialBlockCard from './TutorialBlockCard'
import TutorialMiniStage, { type TutorialEdgeSpec } from './TutorialMiniStage'
import {
  COMPONENT_SCOPE_DEMO_IDS,
  FEEDBACK_DEMO_IDS,
  FUNCTION_DEMO_IDS,
  INPUT_DEMO_IDS,
  LAYER_DEMO_IDS,
  compileDemoProject,
  createComponentDemoDefinition,
  createComponentDemoInstance,
  createComponentScopeDemoProject,
  createFeedbackDemoProject,
  createGetterDemoProject,
  createInputSourceDemoProject,
  createSignalLayersDemoProject,
  getPidDemoModule,
} from './tutorialDemos'

function formatValue(value: number | undefined, digits = 4): string {
  if (value === undefined) {
    return '—'
  }
  if (!Number.isFinite(value)) {
    return '—'
  }
  return String(Number(value.toPrecision(digits)))
}

/* ── 第 3 章：三种信号线与流图层 ─────────────────────── */

export function TutorialSignalLayersDemo() {
  const project = useMemo(() => createSignalLayersDemoProject(), [])
  const blocks = project.blocks
  const connections = project.connections
  const [showData, setShowData] = useState(true)
  const [showBool, setShowBool] = useState(true)
  const [showTrigger, setShowTrigger] = useState(true)
  const kinds = useMemo(
    () => inferConnectionSignalKinds(blocks, connections, [], undefined, []),
    [blocks, connections],
  )

  const edges: TutorialEdgeSpec[] = connections.flatMap((connection): TutorialEdgeSpec[] => {
    const kind = kinds.get(connection.id) ?? 'number'
    if (
      (kind === 'number' && !showData) ||
      (kind === 'bool' && !showBool) ||
      (kind === 'trigger' && !showTrigger)
    ) {
      return []
    }
    return [{ id: connection.id, from: connection.from, to: connection.to, kind, active: true }]
  })

  const card = (blockId: string) => {
    const block = blocks.find((entry) => entry.id === blockId)
    return block ? { block, blocks, connections } : null
  }
  const stageClass = [
    'tv-layer-stage',
    showData ? '' : 'canvas-hide-data-layer',
    showBool ? '' : 'canvas-hide-bool-layer',
    showTrigger ? '' : 'canvas-hide-trigger-layer',
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <div className="tutorial-visual tv-signal-layers" data-testid="tutorial-signal-layers-demo">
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
        <span className="tv-layer-note">颜色按来源与端口语义自动推导</span>
      </div>
      <div className="tutorial-demo-scroll">
        <TutorialMiniStage className={stageClass} edges={edges} style={{ height: 206 }}>
          {card(LAYER_DEMO_IDS.data) && (
            <div className="tv-stage-node tv-layer-data">
              <TutorialBlockCard {...card(LAYER_DEMO_IDS.data)!} />
            </div>
          )}
          {card(LAYER_DEMO_IDS.compare) && (
            <div className="tv-stage-node tv-layer-compare">
              <TutorialBlockCard {...card(LAYER_DEMO_IDS.compare)!} />
            </div>
          )}
          {card(LAYER_DEMO_IDS.trig) && (
            <div className="tv-stage-node tv-layer-trig">
              <TutorialBlockCard {...card(LAYER_DEMO_IDS.trig)!} />
            </div>
          )}
          {card(LAYER_DEMO_IDS.gain) && (
            <div className="tv-stage-node tv-layer-gain">
              <TutorialBlockCard {...card(LAYER_DEMO_IDS.gain)!} />
            </div>
          )}
        </TutorialMiniStage>
      </div>
      <div className="tv-chip-row">
        <span className="tv-chip">
          <i className="tv-line-swatch is-data" aria-hidden="true" />{' '}
          白色数值线：传数值并参与下游重算
        </span>
        <span className="tv-chip">
          <i className="tv-line-swatch is-bool" aria-hidden="true" /> 绿色 bool 线：逻辑 0 / 1
        </span>
        <span className="tv-chip">
          <i className="tv-line-swatch is-trigger" aria-hidden="true" /> 洋红触发线：执行 /
          冻结与顺序
        </span>
        <span className="tv-chip">触发转数值：triggerToData</span>
      </div>
    </div>
  )
}

/* ── 第 3 章：未接线输入设定值 vs 接线 ───────────────── */

export function TutorialInputSourceDemo() {
  const [connected, setConnected] = useState(false)
  const project = useMemo(() => createInputSourceDemoProject(connected), [connected])
  const blocks = project.blocks
  const connections = project.connections
  const kinds = useMemo(
    () => inferConnectionSignalKinds(blocks, connections, [], undefined, []),
    [blocks, connections],
  )
  const edges: TutorialEdgeSpec[] = connections.map((connection) => ({
    id: connection.id,
    from: connection.from,
    to: connection.to,
    kind: kinds.get(connection.id) ?? 'number',
    active: true,
  }))
  const dataBlock = blocks.find((entry) => entry.id === INPUT_DEMO_IDS.data)!
  const gainBlock = blocks.find((entry) => entry.id === INPUT_DEMO_IDS.gain)!

  return (
    <div className="tutorial-visual tv-input-source" data-testid="tutorial-input-source-demo">
      <div className="tv-anatomy-controls" role="group" aria-label="输入来源演示">
        <button
          type="button"
          className={`tv-segment-btn${connected ? '' : ' is-active'}`}
          aria-pressed={!connected}
          onClick={() => setConnected(false)}
        >
          未接线：用常数设定值
        </button>
        <button
          type="button"
          className={`tv-segment-btn${connected ? ' is-active' : ''}`}
          aria-pressed={connected}
          onClick={() => setConnected(true)}
        >
          已接线：设定值停用
        </button>
        <span className="tv-anatomy-mode-note">
          {connected ? 'u 已接线：设定值自动停用，改用输入信号' : 'u 未接线：端口使用常数设定值 2'}
        </span>
      </div>
      <TutorialMiniStage className="tv-input-stage" edges={edges} style={{ height: 210 }}>
        <div className="tv-stage-node tv-input-data">
          <TutorialBlockCard block={dataBlock} blocks={blocks} connections={connections} />
        </div>
        <div className="tv-stage-node tv-input-gain">
          <TutorialBlockCard block={gainBlock} blocks={blocks} connections={connections} />
        </div>
      </TutorialMiniStage>
      <div className="tv-input-footer">
        <div className="tv-input-inspector-mock">
          <span className="tv-visual-caption">右侧属性面板 · 输入设定值</span>
          <p className="field-help">
            端口未连接时使用这里的常数；连接导线后设定值自动停用，改用输入信号。
          </p>
          <label className="field-row tv-input-value-field">
            <span className="field-label">u</span>
            <span className="field-control">
              <input
                className="field-input"
                type="number"
                readOnly
                disabled={connected}
                value={connected ? '' : '2'}
                placeholder={connected ? '已连接' : '未设置'}
                aria-label="演示：u 输入设定值"
              />
            </span>
          </label>
        </div>
        <div className="tv-chip-row">
          <span className="tv-chip">未接线：使用「输入设定值」里的常数</span>
          <span className="tv-chip">接线后：设定值自动停用，不改数据</span>
          <span className="tv-chip">常量源固定显示 constexpr 角标</span>
          <span className="tv-chip">普通元件输入全为常数时可手动勾选 constexpr</span>
        </div>
      </div>
    </div>
  )
}

/* ── 第 3 章：数据反馈回边（真实引擎） ───────────────── */

export function TutorialFeedbackDemo() {
  const project = useMemo(() => createFeedbackDemoProject(), [])
  const blocks = project.blocks
  const connections = project.connections
  const [simulation] = useState(() => compileDemoProject(project).simulation)
  const [tick, setTick] = useState(0)
  const [value, setValue] = useState(0)

  const kinds = useMemo(
    () => inferConnectionSignalKinds(blocks, connections, [], undefined, []),
    [blocks, connections],
  )
  const feedbackEdges = useMemo(
    () => detectFeedbackEdges(blocks, connections),
    [blocks, connections],
  )
  const feedbackInputsByBlock = useMemo(() => {
    const map = new Map<string, { portId: string; kind: 'auto' | 'explicit' }[]>()
    for (const connection of connections) {
      const kind = feedbackEdges.get(connection.id)
      if (!kind) {
        continue
      }
      const entries = map.get(connection.to.blockId) ?? []
      entries.push({ portId: connection.to.port, kind })
      map.set(connection.to.blockId, entries)
    }
    return map
  }, [connections, feedbackEdges])

  const edges: TutorialEdgeSpec[] = connections.map((connection) => ({
    id: connection.id,
    from: connection.from,
    to: connection.to,
    kind: kinds.get(connection.id) ?? 'number',
    active: true,
    feedback: feedbackEdges.has(connection.id),
  }))

  const stepOnce = () => {
    simulation.advance(1)
    setTick(simulation.tick)
    setValue(simulation.getOutputValue(FEEDBACK_DEMO_IDS.sum, 'y') ?? 0)
  }

  const reset = () => {
    simulation.reset()
    setTick(simulation.tick)
    setValue(simulation.getOutputValue(FEEDBACK_DEMO_IDS.sum, 'y') ?? 0)
  }

  const oneBlock = blocks.find((entry) => entry.id === FEEDBACK_DEMO_IDS.one)!
  const sumBlock = blocks.find((entry) => entry.id === FEEDBACK_DEMO_IDS.sum)!

  return (
    <div className="tutorial-visual tv-feedback" data-testid="tutorial-feedback-demo">
      <div className="tv-anatomy-controls">
        <button type="button" className="tv-segment-btn is-active" onClick={stepOnce}>
          单步 +1 tick
        </button>
        <button type="button" className="tv-segment-btn" onClick={reset}>
          复位
        </button>
        <span className="tv-anatomy-mode-note">
          真实引擎运行：每 tick 计算 y = 1 + 上一拍 y（端口 b 上的 z⁻¹ 回边）
        </span>
      </div>
      <TutorialMiniStage className="tv-feedback-stage" edges={edges} style={{ height: 262 }}>
        <div className="tv-stage-node tv-feedback-one">
          <TutorialBlockCard block={oneBlock} blocks={blocks} connections={connections} />
        </div>
        <div className="tv-stage-node tv-feedback-sum">
          <TutorialBlockCard
            block={sumBlock}
            blocks={blocks}
            connections={connections}
            feedbackInputs={feedbackInputsByBlock.get(sumBlock.id) ?? []}
          />
        </div>
      </TutorialMiniStage>
      <div className="tv-runtime-readout tv-feedback-readout">
        <span>
          tick <b>{tick}</b>
        </span>
        <span>
          · 累加.y <b>{formatValue(value)}</b>
        </span>
        <span>· 公式 1 + 上一拍 y</span>
      </div>
      <div className="tv-chip-row">
        <span className="tv-chip">回边保留信号颜色，点划线 + 端口侧 z⁻¹ 徽标</span>
        <span className="tv-chip">输出 = 1、2、3…… 说明 b 读取的是上一 tick 快照</span>
        <span className="tv-chip">需要显式延迟时用单位延迟（unitDelay）</span>
      </div>
      <div className="tv-anatomy-rules">
        <div className="tv-rule-card is-ok">
          <strong>数据 / bool 反馈环</strong>
          <span className="tv-rule-mark">↻ ✓ 允许 · 自动延迟 1 拍（z⁻¹）</span>
        </div>
        <div className="tv-rule-card is-no">
          <strong>触发线反馈环</strong>
          <span className="tv-rule-mark">↻ ✗ 不允许 · 校验与连线直接拒绝</span>
        </div>
        <div className="tv-rule-card">
          <strong>跨作用域条件</strong>
          <span className="tv-rule-mark">bool 标志 + 逻辑运算 → triggerOut</span>
        </div>
      </div>
    </div>
  )
}

/* ── 第 4 章：函数对象结构（真实模块元数据 + 真实节点） ── */

type FunctionPreviewTab = 'init' | 'getter' | 'methods'

function collectModuleCode(module: FunctionModuleDefinition): string[] {
  const getter = module.getter
  const getterName = getter?.name || 'get'
  const lines: string[] = []
  for (const match of module.source.matchAll(
    new RegExp(
      `function\\s+(init|${module.methods.map((method) => method.name).join('|')}|${getterName})\\([^)]*\\)\\s*\\{`,
      'g',
    ),
  )) {
    if (match.index === undefined) {
      continue
    }
    const rest = module.source.slice(match.index)
    const headerEnd = rest.indexOf('{')
    if (headerEnd >= 0) {
      lines.push(`${rest.slice(0, headerEnd + 1).trim()} … }`)
    }
    if (lines.length >= 6) {
      break
    }
  }
  const exportLine = module.source
    .split('\n')
    .map((line) => line.trim())
    .find((line) => line.startsWith('module.exports'))
  if (exportLine) {
    lines.push(exportLine)
  }
  return lines
}

export function TutorialFunctionObjectDemo() {
  const module = useMemo(() => getPidDemoModule(), [])
  const getter = module.getter
  const getterName = getter?.name || 'get'
  const getterLabel = getter?.label ?? getterName
  const [tab, setTab] = useState<FunctionPreviewTab>('getter')
  const [methodName, setMethodName] = useState(module.methods[0]?.name ?? 'update')

  const previewBlocks = useMemo(() => {
    const method = module.methods.find((entry) => entry.name === methodName)
    const methodLabel = method?.label ?? method?.name ?? methodName
    const updateArgs = method
      ? Object.fromEntries(
          method.inputs.map((input, index) =>
            input.kind === 'bool' ? [input.id, 1] : [input.id, index === 0 ? 1 : 2],
          ),
        )
      : {}
    return [
      {
        id: 'demo-fn-preview-update',
        type: 'functionCall',
        name: `${module.name} · ${methodLabel}`,
        position: { x: 0, y: 0 },
        params: {
          moduleId: module.id,
          method: methodName,
          instanceId: 'default',
        },
        inputValues: updateArgs,
      },
      {
        id: 'demo-fn-preview-getter',
        type: 'functionCall',
        name: `${module.name} · ${getterLabel}`,
        position: { x: 0, y: 0 },
        params: {
          moduleId: module.id,
          method: getterName,
          instanceId: 'default',
          outputs: getter?.fields.map((field) => field.id) ?? [],
        },
      },
    ]
  }, [getter, getterLabel, getterName, methodName, module])

  const currentMethod = module.methods.find((entry) => entry.name === methodName)
  const activeBlock =
    tab === 'getter' ? previewBlocks[1] : tab === 'methods' ? previewBlocks[0] : undefined
  const moduleCode = useMemo(() => collectModuleCode(module), [module])

  return (
    <div className="tutorial-visual tv-fn-object" data-testid="tutorial-function-object-demo">
      <div className="tv-fn-object-grid">
        <div className="tv-fn-module-card">
          <div className="tv-fn-module-head">
            <span>{module.name}</span>
            <em>
              {module.libraryName} · {module.methods.length} 个普通方法 + getter
            </em>
          </div>
          <p className="tv-fn-module-desc">{module.description}</p>
          <div className="tv-fn-hooks">
            <button
              type="button"
              className={`tv-fn-tab${tab === 'init' ? ' is-active' : ''}`}
              aria-pressed={tab === 'init'}
              onClick={() => setTab('init')}
            >
              <span className="tv-fn-hook-badge">init</span>
              <span>初始化钩子</span>
              <em>自动 · {module.params.length} 参数</em>
            </button>
            {getter && (
              <button
                type="button"
                className={`tv-fn-tab is-getter${tab === 'getter' ? ' is-active' : ''}`}
                aria-pressed={tab === 'getter'}
                onClick={() => setTab('getter')}
              >
                <span className="tv-fn-hook-badge is-getter">getter</span>
                <span>{getterLabel}</span>
                <em>{getter.fields.length} 字段</em>
              </button>
            )}
          </div>
          <div className="tv-fn-methods-label">普通方法（点击预览节点）</div>
          <div className="tv-fn-methods-list">
            {module.methods.map((method) => (
              <button
                key={method.name}
                type="button"
                className={`tv-fn-tab${
                  tab === 'methods' && methodName === method.name ? ' is-active' : ''
                }`}
                aria-pressed={tab === 'methods' && methodName === method.name}
                onClick={() => {
                  setMethodName(method.name)
                  setTab('methods')
                }}
              >
                <span>{method.label ?? method.name}</span>
                <em>
                  {method.inputs.length}→{method.outputs.length}
                </em>
              </button>
            ))}
          </div>
          <div className="tv-fn-shared-note">
            节点实例徽标 <code>#default</code>：同一模块 + 同一实例 id 共享对象状态；不同实例 id
            相互隔离。
          </div>
        </div>
        <div className="tv-fn-preview">
          {tab === 'init' ? (
            <div className="tv-fn-init-preview">
              <span className="tv-fn-hook-badge">init</span>
              <strong>不是画布节点</strong>
              <p>实例创建 / 仿真复位时自动调用一次，负责初始化内部状态。</p>
              <div className="tv-rule-chips">
                {module.params.slice(0, 6).map((param) => (
                  <span key={param.id}>
                    {param.label} = {String(param.defaultValue)}
                  </span>
                ))}
              </div>
            </div>
          ) : (
            activeBlock && (
              <div className="tv-fn-preview-stage">
                <span className="tv-visual-caption">
                  {tab === 'getter'
                    ? '拖入画布的 getter 特殊节点（只读状态快照）'
                    : `方法节点：${currentMethod?.label ?? currentMethod?.name ?? ''}（每次触发调用一次）`}
                </span>
                <div className="tv-inspector-node-wrap">
                  <TutorialBlockCard
                    block={activeBlock}
                    blocks={previewBlocks}
                    connections={[]}
                    functionModules={[module]}
                  />
                </div>
                {tab === 'getter' && (
                  <p className="field-help">
                    getter
                    是函数对象模块的特殊固定钩子：只读返回状态快照、不改变实例状态；输出字段在属性面板勾选。
                  </p>
                )}
              </div>
            )
          )}
          <details className="tv-fn-code-details">
            <summary>查看模块导出钩子（真实内置源码摘录）</summary>
            <pre className="tv-code">{moduleCode.join('\n')}</pre>
          </details>
        </div>
      </div>
    </div>
  )
}

/* ── 第 4 章：getter 节点字段选择与同 tick 触发顺序 ───── */

export function TutorialGetterDemo() {
  const module = useMemo(() => getPidDemoModule(), [])
  const fields = useMemo(() => module.getter?.fields ?? [], [module])
  const [selected, setSelected] = useState<string[]>(() => fields.map((field) => field.id))

  const demo = useMemo(() => {
    const project = createGetterDemoProject(selected)
    const { simulation } = compileDemoProject(project)
    simulation.advance(1)
    const values: Record<string, number | undefined> = {}
    for (const field of fields) {
      values[field.id] = simulation.getOutputValue(FUNCTION_DEMO_IDS.getter, field.id)
    }
    return {
      project,
      values,
      updateDone: simulation.getOutputValue(FUNCTION_DEMO_IDS.update, '__done') ?? 0,
      getterDone: simulation.getOutputValue(FUNCTION_DEMO_IDS.getter, '__done') ?? 0,
    }
  }, [fields, selected])

  const blocks = demo.project.blocks
  const connections = demo.project.connections
  const modules = useMemo(
    () => demo.project.functionModules ?? [module],
    [demo.project.functionModules, module],
  )
  const kinds = useMemo(
    () => inferConnectionSignalKinds(blocks, connections, [], undefined, modules),
    [blocks, connections, modules],
  )
  const edges: TutorialEdgeSpec[] = connections.map((connection) => ({
    id: connection.id,
    from: connection.from,
    to: connection.to,
    kind: kinds.get(connection.id) ?? 'trigger',
    active: true,
  }))

  const toggle = (fieldId: string) => {
    setSelected((previous) =>
      previous.includes(fieldId)
        ? previous.filter((entry) => entry !== fieldId)
        : [...previous, fieldId],
    )
  }

  const card = (blockId: string) => {
    const block = blocks.find((entry) => entry.id === blockId)
    return block ? { block, blocks, connections, functionModules: modules } : null
  }

  return (
    <div className="tutorial-visual tv-getter-demo" data-testid="tutorial-getter-demo">
      <div className="tutorial-demo-scroll">
        <TutorialMiniStage className="tv-getter-stage" edges={edges} style={{ height: 236 }}>
          {card(FUNCTION_DEMO_IDS.clock) && (
            <div className="tv-stage-node tv-getter-clock">
              <TutorialBlockCard {...card(FUNCTION_DEMO_IDS.clock)!} />
            </div>
          )}
          {card(FUNCTION_DEMO_IDS.update) && (
            <div className="tv-stage-node tv-getter-update">
              <TutorialBlockCard {...card(FUNCTION_DEMO_IDS.update)!} />
            </div>
          )}
          {card(FUNCTION_DEMO_IDS.getter) && (
            <div className="tv-stage-node tv-getter-node">
              <TutorialBlockCard {...card(FUNCTION_DEMO_IDS.getter)!} />
            </div>
          )}
          <div className="tv-runtime-readout tv-getter-readout">
            <span>update.__done</span>
            <b>{formatValue(demo.updateDone, 2)}</b>
            <span>· getter.__done</span>
            <b>{formatValue(demo.getterDone, 2)}</b>
            {fields.map((field) => (
              <span key={field.id}>
                · {field.label ?? field.id}
                <b>{selected.includes(field.id) ? formatValue(demo.values[field.id]) : '—'}</b>
              </span>
            ))}
          </div>
        </TutorialMiniStage>
      </div>
      <div className="tv-getter-config">
        <div className="inspector-getter-section">
          <h3>
            getter 输出字段（{selected.length}）<span className="badge getter-badge">getter</span>
          </h3>
          <div className="getter-field-list" role="group" aria-label="演示：getter 输出字段">
            {fields.map((field) => (
              <label className="field-checkbox getter-field-option" key={field.id}>
                <input
                  type="checkbox"
                  checked={selected.includes(field.id)}
                  onChange={() => toggle(field.id)}
                />
                <span>{field.label ?? field.id}</span>
                <span className="getter-field-id">{field.id}</span>
              </label>
            ))}
          </div>
          <p className="field-help">
            getter 为特殊固定钩子：只读返回内部状态快照，不改变实例状态。仅勾选字段生成输出端口；
            取消已连接字段会自动断开其连线。
          </p>
        </div>
        <div className="tv-getter-notes">
          <div className="tv-chip-row">
            <span className="tv-chip">周期触发 → update.__trigger</span>
            <span className="tv-chip">update.__done → getter.__trigger</span>
            <span className="tv-chip">同一实例 #default 共享状态</span>
          </div>
          <p className="field-help">
            用 <code>update.__done → getter.__trigger</code> 保证同一 tick 内先更新、再读取； update
            冻结时 __done 无效，getter 也随之冻结。
          </p>
        </div>
      </div>
    </div>
  )
}

/* ── 第 4 章：自定义函数对象（新建 / 导入 / 本地副本） ──── */

export function TutorialCustomFunctionDemo() {
  const module = useMemo(() => getPidDemoModule(), [])
  const code = useMemo(() => collectModuleCode(module), [module])
  const [mode, setMode] = useState<'create' | 'edit'>('create')

  return (
    <div className="tutorial-visual tv-custom-fn" data-testid="tutorial-custom-function-demo">
      <div className="tv-anatomy-controls" role="group" aria-label="自定义函数对象演示">
        <button
          type="button"
          className={`tv-segment-btn${mode === 'create' ? ' is-active' : ''}`}
          aria-pressed={mode === 'create'}
          onClick={() => setMode('create')}
        >
          新建 / 导入
        </button>
        <button
          type="button"
          className={`tv-segment-btn${mode === 'edit' ? ' is-active' : ''}`}
          aria-pressed={mode === 'edit'}
          onClick={() => setMode('edit')}
        >
          编辑内置 → 本地副本
        </button>
      </div>
      <div className="tv-custom-fn-grid">
        <div className="tv-fn-library-mock">
          <div className="library-tabs tv-place-tabs" role="tablist" aria-label="库切换（演示）">
            <span className="library-tab">元件库</span>
            <span className="library-tab">组件库</span>
            <span className="library-tab library-tab-active" aria-selected="true">
              函数库
            </span>
          </div>
          <label className="palette-search tv-place-search">
            <span className="sr-only">搜索函数对象或方法</span>
            <input
              type="search"
              readOnly
              placeholder="搜索函数对象或方法"
              aria-label="演示：搜索函数对象或方法"
            />
          </label>
          <div className="tv-lib-mock-actions">
            <span className="btn btn-small btn-primary">+ 新建函数对象</span>
            <span className="btn btn-small">导入 .js / .json</span>
          </div>
          <div className="tv-fn-flow-steps">
            {mode === 'create' ? (
              <>
                <div className="tv-fn-flow-step">
                  <span className="tv-fn-step-num">1</span>
                  <div>
                    <strong>新建或导入</strong>
                    <span>
                      「+ 新建函数对象」打开编辑器；或导入单个 / 多个 .js 源码与函数库 .json
                    </span>
                  </div>
                </div>
                <div className="tv-fn-flow-step">
                  <span className="tv-fn-step-num">2</span>
                  <div>
                    <strong>写 init、方法与 getter</strong>
                    <span>init 自动调用；普通方法每次触发调用；getter 只读返回状态快照</span>
                  </div>
                </div>
                <div className="tv-fn-flow-step">
                  <span className="tv-fn-step-num">3</span>
                  <div>
                    <strong>保存与复用</strong>
                    <span>
                      保存到本地函数库（本地库）或随工程保存；函数库可导出 .functions.json
                    </span>
                  </div>
                </div>
              </>
            ) : (
              <>
                <div className="tv-fn-flow-step">
                  <span className="tv-fn-step-num">1</span>
                  <div>
                    <strong>内置函数对象只读</strong>
                    <span>点击卡片上的 ✎ 编辑内置模块时不会修改内置源码</span>
                  </div>
                </div>
                <div className="tv-fn-flow-step">
                  <span className="tv-fn-step-num">2</span>
                  <div>
                    <strong>保存时自动创建本地副本</strong>
                    <span>名称变为「…（副本）」，归入「本地函数」本地库，可继续修改</span>
                  </div>
                </div>
                <div className="tv-fn-flow-step">
                  <span className="tv-fn-step-num">3</span>
                  <div>
                    <strong>工程内同步</strong>
                    <span>本地保存后同步工程中的模块定义与已放置调用节点</span>
                  </div>
                </div>
              </>
            )}
          </div>
          <div className="tv-lib-source-row">
            <span className="library-source-label">内置库 / 工程库 / 本地库</span>
            <span className="library-source-rule" aria-hidden="true" />
          </div>
          <div className="tv-chip-row">
            <span className="tv-chip">内置库：随应用提供</span>
            <span className="tv-chip">工程库：当前工程自定义</span>
            <span className="tv-chip">本地库：保存在本机浏览器</span>
          </div>
        </div>
        <div className="tv-fn-code-panel">
          <div className="tv-fn-code-head">
            <span className="tv-fn-hook-badge is-getter">JS</span>
            <span>模块导出要求（真实内置 PID 源码摘录）</span>
          </div>
          <pre className="tv-code">{code.join('\n')}</pre>
          <div className="tv-fn-hook-caption">
            <span>
              <b>init</b>：创建实例 / 仿真复位时自动调用，不作为画布节点
            </span>
            <span>
              <b>普通方法</b>：template 对齐，节点每次触发调用一次
            </span>
            <span>
              <b>getter</b>：特殊固定钩子，只读快照；字段由模块元数据声明
            </span>
          </div>
        </div>
      </div>
    </div>
  )
}

/* ── 第 5 章：创建自定义组件（选区 → 组件） ───────────── */

export function TutorialComponentCreateDemo() {
  const component = useMemo(() => createComponentDemoDefinition(), [])
  const instance = useMemo(() => createComponentDemoInstance(component), [component])
  const [created, setCreated] = useState(false)

  return (
    <div
      className="tutorial-visual tv-component-create"
      data-testid="tutorial-component-create-demo"
    >
      <div className="tv-comp-create-grid">
        <aside className="panel inspector tv-comp-select-panel" aria-label="属性面板（多选演示）">
          <header className="panel-header">
            <h2>属性</h2>
            <span className="panel-header-actions">
              <span className="panel-count">2 个元件</span>
            </span>
          </header>
          <div className="inspector-content">
            <div className="inspector-meta">
              <span
                className="cat-dot"
                style={{ background: 'var(--accent)' }}
                aria-hidden="true"
              />
              <span className="inspector-type">多选</span>
              <span className="inspector-id">2 个元件</span>
            </div>
            <div className="inspector-selection-list">
              <span className="inspector-selection-item">增益 1</span>
              <span className="inspector-selection-item">饱和 1</span>
            </div>
            <p className="field-help">可拖动多选元件，或按 Delete 删除全部选中元件。</p>
            <button
              type="button"
              className="btn btn-primary"
              aria-pressed={created}
              onClick={() => setCreated(true)}
            >
              用所选元件创建组件
            </button>
            <p className="field-help">
              组件内部暂不支持示波器 / 数显笔；不能把组件接口块再嵌套为组件。
            </p>
          </div>
        </aside>
        <span className="tv-inspector-arrow" aria-hidden="true">
          →
        </span>
        <div className="tv-comp-preview-area">
          {created ? (
            <>
              <div className="tv-stage-node tv-comp-preview-node">
                <TutorialBlockCard
                  block={instance}
                  blocks={[instance]}
                  connections={[]}
                  components={[component]}
                />
              </div>
              <div className="tv-chip-row">
                <span className="tv-chip">自动生成输入 in1 / 输出 out1 接口</span>
                <span className="tv-chip">库：本地组件 · 由选区创建的组件</span>
                <span className="tv-chip">原选区被替换为组件实例，内部连接保留</span>
              </div>
            </>
          ) : (
            <div className="tv-comp-placeholder">
              <span className="tv-place-empty-arrow" aria-hidden="true">
                ←
              </span>
              <span>选中多个元件后，点击左侧「用所选元件创建组件」</span>
            </div>
          )}
        </div>
      </div>
      <div className="tv-comp-create-footer">
        <div className="tv-lib-mock-actions is-row">
          <span className="btn btn-small btn-primary">+ 新建空白组件</span>
          <span className="btn btn-small">导入组件库</span>
        </div>
        <div className="tv-chip-row">
          <span className="tv-chip">组件库分区：内置库 / 工程库 / 本地库</span>
          <span className="tv-chip">组件可继续嵌套其他组件</span>
          <span className="tv-chip">支持导入 / 导出 .library.json 组件库</span>
        </div>
      </div>
    </div>
  )
}

/* ── 第 5 章：组件编辑器（接口、参数、嵌套） ───────────── */

export function TutorialComponentEditDemo() {
  const component = useMemo(() => createComponentDemoDefinition(), [])
  const nested: ComponentDefinition = useMemo(
    () => ({
      id: 'demo-nested-component',
      name: '滤波组件',
      description: '嵌套在组件内部的另一个组件',
      libraryId: 'local',
      libraryName: '本地组件',
      inputs: [{ id: 'u', label: 'u' }],
      outputs: [{ id: 'y', label: 'y' }],
      params: [],
      blocks: [],
      connections: [],
    }),
    [],
  )
  const blocks = useMemo(
    () => [
      {
        id: 'demo-cedit-gain',
        type: 'gain',
        name: '增益 1',
        position: { x: 0, y: 0 },
        params: { k: 2 },
      },
      {
        id: 'demo-cedit-nested',
        type: 'component',
        name: nested.name,
        position: { x: 0, y: 0 },
        params: { componentId: nested.id },
      },
    ],
    [nested.id, nested.name],
  )
  const connections = useMemo(
    () => [
      {
        id: 'demo-cedit-c1',
        from: { blockId: 'demo-cedit-gain', port: 'y' },
        to: { blockId: 'demo-cedit-nested', port: 'u' },
      },
    ],
    [],
  )
  const kind = useMemo(
    () => inferConnectionSignalKinds(blocks, connections, [component, nested], undefined, []),
    [blocks, component, connections, nested],
  )
  const edges: TutorialEdgeSpec[] = connections.map((connection) => ({
    id: connection.id,
    from: connection.from,
    to: connection.to,
    kind: kind.get(connection.id) ?? 'number',
    active: true,
  }))

  return (
    <div className="tutorial-visual tv-comp-editor" data-testid="tutorial-component-edit-demo">
      <div className="tv-comp-editor-card">
        <header className="tv-comp-editor-head">
          <div className="tv-comp-breadcrumb" aria-label="组件层级">
            <span>主工程</span>
            <span className="component-breadcrumb-sep">/</span>
            <strong>组件 2</strong>
          </div>
          <span className="component-editor-badge">组件编辑</span>
          <input
            className="component-title-input tv-comp-title"
            readOnly
            value="组件 2"
            aria-label="组件名称（演示）"
          />
          <div className="component-editor-actions tv-comp-actions">
            <span className="btn btn-small">自动布局</span>
            <span className="btn btn-small">适应视图</span>
            <span className="btn btn-small">导出组件库</span>
            <span className="btn btn-small">保存到本地</span>
            <span className="btn btn-small">返回上层</span>
            <span className="btn btn-small btn-primary">完成编辑</span>
          </div>
        </header>
        <div className="tv-comp-editor-body">
          <aside className="tv-comp-config" aria-label="组件接口与参数">
            <div className="tv-comp-config-group">
              <div className="tv-comp-config-heading">
                <h3>输入接口</h3>
                <span className="btn btn-small">+ 输入</span>
              </div>
              <div className="tv-comp-config-row">
                <span className="component-port-id">in1</span>
                <input
                  className="field-input"
                  readOnly
                  value="增益 1.u"
                  aria-label="输入接口 in1 名称"
                />
              </div>
            </div>
            <div className="tv-comp-config-group">
              <div className="tv-comp-config-heading">
                <h3>输出接口</h3>
                <span className="btn btn-small">+ 输出</span>
              </div>
              <div className="tv-comp-config-row">
                <span className="component-port-id">out1</span>
                <input
                  className="field-input"
                  readOnly
                  value="饱和 1.y"
                  aria-label="输出接口 out1 名称"
                />
              </div>
            </div>
            <div className="tv-comp-config-group">
              <div className="tv-comp-config-heading">
                <h3>参数</h3>
                <span className="btn btn-small">+ 参数</span>
              </div>
              <div className="tv-comp-config-row">
                <span className="component-port-id">k</span>
                <input
                  className="field-input"
                  readOnly
                  value="增益 K · 默认 2"
                  aria-label="组件参数 k"
                />
              </div>
            </div>
            <p className="field-help">
              组件接口、参数和内部块都随组件定义保存；内部块参数可绑定到组件参数。
            </p>
          </aside>
          <div className="tv-comp-inner-canvas">
            <span className="tv-visual-caption">
              组件内部画布（可继续放置并嵌套其他组件，如「滤波组件」）
            </span>
            <TutorialMiniStage
              className="tv-comp-inner-stage"
              edges={edges}
              style={{ height: 188 }}
            >
              <div className="tv-stage-node tv-comp-inner-gain">
                <TutorialBlockCard
                  block={blocks[0]}
                  blocks={blocks}
                  connections={connections}
                  components={[component, nested]}
                />
              </div>
              <div className="tv-stage-node tv-comp-inner-nested">
                <TutorialBlockCard
                  block={blocks[1]}
                  blocks={blocks}
                  connections={connections}
                  components={[component, nested]}
                />
              </div>
            </TutorialMiniStage>
            <div className="tv-chip-row">
              <span className="tv-chip">双击组件实例 / 属性面板「进入组件编辑」</span>
              <span className="tv-chip">点击外部背景或「完成编辑」保存并退出</span>
              <span className="tv-chip">「保存到本地」写入本地组件库</span>
              <span className="tv-chip">「导出组件库」递归包含嵌套依赖</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

/* ── 第 5 章：组件触发作用域（真实引擎展开） ───────────── */

type ComponentScopeMode = 'active' | 'frozen' | 'root'

const COMPONENT_SCOPE_MODES: { id: ComponentScopeMode; label: string }[] = [
  { id: 'active', label: '外层触发有效' },
  { id: 'frozen', label: '外层触发无效' },
  { id: 'root', label: '断开触发线（根作用域）' },
]

export function TutorialComponentScopeDemo() {
  const [mode, setMode] = useState<ComponentScopeMode>('active')
  const demo = useMemo(() => {
    const connectTrigger = mode !== 'root'
    const project = createComponentScopeDemoProject(1, connectTrigger)
    const component = project.components[0] as ComponentDefinition
    const { simulation } = compileDemoProject(project)
    simulation.advance(1)
    if (mode === 'frozen') {
      simulation.updateParams(COMPONENT_SCOPE_DEMO_IDS.flag, { value: 0 })
      simulation.advance(1)
    }
    const frozenIds = simulation.getFrozenBlockIds()
    const y = simulation.getOutputValue('demo-cscope-comp::demo-cscope-out', 'y') ?? 0
    const done = simulation.getOutputValue(COMPONENT_SCOPE_DEMO_IDS.comp, '__done')
    return {
      project,
      component,
      frozenIds,
      y,
      done: done ?? 0,
      hasDone: connectTrigger,
    }
  }, [mode])

  const blocks = demo.project.blocks.map((block) =>
    block.id === COMPONENT_SCOPE_DEMO_IDS.flag && mode === 'frozen'
      ? { ...block, params: { ...block.params, value: 0 } }
      : block,
  )
  const connections = demo.project.connections
  const components = demo.project.components
  const kinds = useMemo(
    () => inferConnectionSignalKinds(blocks, connections, components, undefined, []),
    [blocks, components, connections],
  )
  const frozen =
    demo.frozenIds.includes(COMPONENT_SCOPE_DEMO_IDS.comp) ||
    demo.frozenIds.some((id) => id.startsWith(`${COMPONENT_SCOPE_DEMO_IDS.comp}::`))
  const edges: TutorialEdgeSpec[] = connections.map((connection) => {
    const kind = kinds.get(connection.id) ?? 'number'
    const active = mode === 'active' ? true : mode === 'frozen' ? false : kind !== 'trigger'
    return {
      id: connection.id,
      from: connection.from,
      to: connection.to,
      kind,
      active,
      dim: !active,
    }
  })
  const internalBlocks = demo.component.blocks
  const internalConnections = demo.component.connections
  const internalKinds = useMemo(
    () =>
      inferConnectionSignalKinds(internalBlocks, internalConnections, components, undefined, []),
    [components, internalBlocks, internalConnections],
  )
  const internalEdges: TutorialEdgeSpec[] = internalConnections.map((connection) => ({
    id: connection.id,
    from: connection.from,
    to: connection.to,
    kind: internalKinds.get(connection.id) ?? 'number',
    active: mode !== 'frozen',
    dim: mode === 'frozen',
  }))

  const card = (blockId: string) => {
    const block = blocks.find((entry) => entry.id === blockId)
    return block
      ? {
          block,
          blocks,
          connections,
          components,
          frozen: blockId === COMPONENT_SCOPE_DEMO_IDS.comp ? frozen : undefined,
        }
      : null
  }

  const caption =
    mode === 'root'
      ? `触发线断开：组件位于根作用域，内部图每 tick 执行且组件不提供 __done。引擎读数：组件输出 y = ${formatValue(demo.y)}。`
      : mode === 'frozen'
        ? `外层触发无效：整个组件冻结，内部所有元件继承外层作用域一起冻结、不读取输入；组件输出保持上一拍（引擎读数 y = ${formatValue(demo.y)}），__done 无效。`
        : `外层触发有效：内部图随组件执行，组件 __done 在内部全部执行完成后才有效（引擎读数 y = ${formatValue(demo.y)}，__done = ${formatValue(demo.done, 2)}）。`

  return (
    <div className="tutorial-visual tv-component-scope" data-testid="tutorial-component-scope-demo">
      <div className="tv-anatomy-controls" role="group" aria-label="组件触发作用域演示">
        {COMPONENT_SCOPE_MODES.map((entry) => (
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
          {mode === 'root'
            ? '组件未接 __trigger：内部块每 tick 执行'
            : mode === 'frozen'
              ? '条件常量 = 0，组件及其内部全部冻结'
              : '条件常量 = 1，触发传给组件'}
        </span>
      </div>
      <div className="tutorial-demo-scroll">
        <TutorialMiniStage className="tv-comp-scope-stage" edges={edges} style={{ height: 254 }}>
          {card(COMPONENT_SCOPE_DEMO_IDS.flag) && (
            <div className="tv-stage-node tv-comp-scope-flag">
              <TutorialBlockCard {...card(COMPONENT_SCOPE_DEMO_IDS.flag)!} />
            </div>
          )}
          {card(COMPONENT_SCOPE_DEMO_IDS.trig) && (
            <div className="tv-stage-node tv-comp-scope-trig">
              <TutorialBlockCard {...card(COMPONENT_SCOPE_DEMO_IDS.trig)!} />
            </div>
          )}
          {card(COMPONENT_SCOPE_DEMO_IDS.data) && (
            <div className="tv-stage-node tv-comp-scope-data">
              <TutorialBlockCard {...card(COMPONENT_SCOPE_DEMO_IDS.data)!} />
            </div>
          )}
          {card(COMPONENT_SCOPE_DEMO_IDS.comp) && (
            <div className="tv-stage-node tv-comp-scope-instance">
              <TutorialBlockCard {...card(COMPONENT_SCOPE_DEMO_IDS.comp)!} />
              <div className="tv-runtime-readout tv-comp-scope-readout">
                <span>组件 y</span>
                <b>{formatValue(demo.y)}</b>
                {frozen && <em>保持</em>}
                {demo.hasDone && (
                  <>
                    <span>· __done</span>
                    <b>{formatValue(demo.done, 2)}</b>
                  </>
                )}
              </div>
            </div>
          )}
        </TutorialMiniStage>
      </div>
      <div className="tv-comp-internal">
        <div className="tv-comp-internal-head">
          <strong>组件内部图（继承外层作用域）</strong>
          <span>
            {mode === 'frozen'
              ? '外层冻结 → 内部全部冻结，不读取输入'
              : mode === 'root'
                ? '根作用域 → 内部每 tick 执行'
                : '外层触发有效 → 内部随组件执行'}
          </span>
        </div>
        <TutorialMiniStage
          className="tv-comp-internal-stage"
          edges={internalEdges}
          style={{ height: 166 }}
        >
          {internalBlocks.map((block, index) => (
            <div key={block.id} className={`tv-stage-node tv-comp-internal-node-${index}`}>
              <TutorialBlockCard
                block={block}
                blocks={internalBlocks}
                connections={internalConnections}
                components={components}
                frozen={mode === 'frozen'}
              />
            </div>
          ))}
        </TutorialMiniStage>
      </div>
      <p className={`tv-anatomy-caption is-${mode}`}>{caption}</p>
      <p className="tv-anatomy-note">
        组件 / 函数返回的 <code>trigger</code> 输出才是新的触发源并开启独立子作用域；
        <code>__done</code>{' '}
        只传递触发。冻结时内部全部块不执行、不读取输入，数据输出保持，触发输出（含{' '}
        <code>__done</code>）清零。
      </p>
    </div>
  )
}
