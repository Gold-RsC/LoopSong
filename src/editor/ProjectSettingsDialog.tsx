import { useEffect, useState } from 'react'
import { useDialogFocus } from '../lib/useDialogFocus'
import { useEngineStore } from '../store/engineStore'
import { useProjectStore } from '../store/projectStore'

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
  const setMetaName = useProjectStore((state) => state.setMetaName)
  const setPresentationMode = useProjectStore((state) => state.setPresentationMode)
  const running = useEngineStore((state) => state.status.running)

  const [name, setName] = useState(project.meta.name)
  const [tickRate, setTickRate] = useState(String(project.global.tickRate))
  const [mode, setMode] = useState(project.global.mode)
  const [presentationMode, setPresentationModeDraft] = useState(
    project.presentation?.mode ?? 'compact',
  )
  const [error, setError] = useState<string | null>(null)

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
    setPresentationMode(presentationMode)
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

          <label className="field-row">
            <span className="field-label">展示模式</span>
            <span className="field-control">
              <select
                className="field-input"
                value={presentationMode}
                disabled={running}
                aria-label="展示模式"
                onChange={(event) =>
                  setPresentationModeDraft(event.target.value as 'compact' | 'control-flow')
                }
              >
                <option value="compact">紧凑复用（控制算法封装为组件 / 函数对象）</option>
                <option value="control-flow">控制展示（显式展示参考、误差、控制器、限幅等）</option>
              </select>
            </span>
            <span className="field-help">控制展示模式适合查看控制链路；不影响仿真运行。</span>
          </label>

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
