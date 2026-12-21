import { useEffect, useState } from 'react'
import { useDialogFocus } from '../lib/useDialogFocus'
import { useEngineStore } from '../store/engineStore'
import { getOrderPolicy, type OrderPolicy } from '../schema/project'
import { useProjectStore } from '../store/projectStore'
import { useUiStore } from '../store/uiStore'

interface ProjectSettingsDialogProps {
  open: boolean
  onClose: () => void
}

interface ProjectSettingsContentProps {
  onClose: () => void
}

function ProjectSettingsContent({ onClose }: ProjectSettingsContentProps) {
  const dialogRef = useDialogFocus<HTMLDivElement>()
  const project = useProjectStore((state) => state.project)
  const setGlobal = useProjectStore((state) => state.setGlobal)
  const setFlatMode = useProjectStore((state) => state.setFlatMode)
  const setOrderPolicy = useProjectStore((state) => state.setOrderPolicy)
  const setMetaName = useProjectStore((state) => state.setMetaName)
  const running = useEngineStore((state) => state.status.running)

  const [name, setName] = useState(project.meta.name)
  const [tickRate, setTickRate] = useState(String(project.global.tickRate))
  const [mode, setMode] = useState(project.global.mode)
  const [flatMode, setFlatModeState] = useState(project.flatMode === true)
  const [orderPolicy, setOrderPolicyState] = useState<OrderPolicy>(getOrderPolicy(project))
  const [error, setError] = useState<string | null>(null)
  const setProjectSettingsOrderPolicyDraft = useUiStore(
    (state) => state.setProjectSettingsOrderPolicyDraft,
  )
  const setProjectSettingsFlatModeDraft = useUiStore(
    (state) => state.setProjectSettingsFlatModeDraft,
  )

  useEffect(() => {
    setProjectSettingsOrderPolicyDraft(orderPolicy)
    return () => setProjectSettingsOrderPolicyDraft(null)
  }, [orderPolicy, setProjectSettingsOrderPolicyDraft])

  useEffect(() => {
    setProjectSettingsFlatModeDraft(flatMode)
    return () => setProjectSettingsFlatModeDraft(null)
  }, [flatMode, setProjectSettingsFlatModeDraft])

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [onClose])

  const apply = () => {
    const rate = Number(tickRate)
    if (!Number.isInteger(rate) || rate < 1 || rate > 1_000_000) {
      setError('tickRate 必须是 1..1,000,000 的整数')
      return
    }
    const trimmed = name.trim()
    if (trimmed.length === 0) {
      setError('工程名称不能为空')
      return
    }
    if (trimmed !== project.meta.name) {
      setMetaName(trimmed)
    }
    setGlobal({ tickRate: rate, mode })
    if ((project.flatMode === true) !== flatMode) {
      setFlatMode(flatMode)
    }
    if (getOrderPolicy(project) !== orderPolicy) {
      setOrderPolicy(orderPolicy)
    }
    onClose()
  }

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose()
        }
      }}
    >
      <div
        ref={dialogRef}
        className="modal modal-small"
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-title"
      >
        <header className="modal-header">
          <h2 id="settings-title">工程设置</h2>
          <button className="icon-btn" type="button" onClick={onClose} aria-label="关闭">
            ✕
          </button>
        </header>

        <div className="modal-body">
          {running && <p className="field-error">运行中不可修改工程设置，请先暂停或复位。</p>}

          <label className="field-row">
            <span className="field-label">工程名称</span>
            <span className="field-control">
              <input
                className="field-input"
                type="text"
                value={name}
                disabled={running}
                onChange={(event) => setName(event.target.value)}
              />
            </span>
          </label>

          <label className="field-row">
            <span className="field-label">tickRate</span>
            <span className="field-control">
              <input
                className="field-input"
                type="number"
                min={1}
                max={1_000_000}
                step={1}
                value={tickRate}
                disabled={running}
                onChange={(event) => setTickRate(event.target.value)}
              />
            </span>
            <span className="field-help">默认 20000 tick/s</span>
          </label>

          <label className="field-row">
            <span className="field-label">运行模式</span>
            <span className="field-control">
              <select
                className="field-input"
                value={mode}
                disabled={running}
                onChange={(event) => setMode(event.target.value as 'realtime' | 'max')}
              >
                <option value="realtime">实时（1 s 仿真 ≤ 1 s 墙钟）</option>
                <option value="max">尽快（可超过实时）</option>
              </select>
            </span>
          </label>

          <div className="field-row">
            <span className="field-label">扁平模式</span>
            <label className="field-checkbox">
              <input
                type="checkbox"
                aria-label="扁平模式"
                checked={flatMode}
                disabled={running}
                onChange={(event) => setFlatModeState(event.target.checked)}
              />
              <span>开启扁平模式</span>
            </label>
            <span className="field-help">
              开启后画布上的组件以扁平框展开显示内部结构，可直接选中、拖动、连线和编辑内部元件属性；不影响仿真语义。
            </span>
          </div>

          <div className="field-row">
            <span className="field-label" id="project-order-policy-label">
              执行顺序判定
            </span>
            <div
              className="field-control order-policy-options"
              role="radiogroup"
              aria-labelledby="project-order-policy-label"
            >
              <label className="field-checkbox">
                <input
                  type="radio"
                  name="project-order-policy"
                  value="loose"
                  aria-label="松判"
                  data-testid="order-policy-loose"
                  checked={orderPolicy === 'loose'}
                  disabled={running}
                  onChange={() => setOrderPolicyState('loose')}
                />
                <span>松判（默认）</span>
              </label>
              <label className="field-checkbox">
                <input
                  type="radio"
                  name="project-order-policy"
                  value="strict"
                  aria-label="严判"
                  data-testid="order-policy-strict"
                  checked={orderPolicy === 'strict'}
                  disabled={running}
                  onChange={() => setOrderPolicyState('strict')}
                />
                <span>严判</span>
              </label>
            </div>
            <span className="field-help">
              松判：不要求唯一执行顺序，没有语义先后要求的节点按引擎默认拓扑序执行，可自由省略顺序连线；
              严判：要求执行顺序唯一确定，存在并列可执行节点会报错，需要补最少量顺序连线或调整依赖。
            </span>
          </div>

          {error && <p className="field-error">{error}</p>}
        </div>

        <footer className="modal-footer">
          <button className="btn" type="button" onClick={onClose}>
            取消
          </button>
          <button className="btn btn-primary" type="button" onClick={apply} disabled={running}>
            应用
          </button>
        </footer>
      </div>
    </div>
  )
}

export default function ProjectSettingsDialog({ open, onClose }: ProjectSettingsDialogProps) {
  if (!open) {
    return null
  }
  return <ProjectSettingsContent onClose={onClose} />
}
