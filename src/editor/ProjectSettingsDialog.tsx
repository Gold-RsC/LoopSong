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
  const setFlatMode = useProjectStore((state) => state.setFlatMode)
  const setMetaName = useProjectStore((state) => state.setMetaName)
  const running = useEngineStore((state) => state.status.running)

  const [name, setName] = useState(project.meta.name)
  const [tickRate, setTickRate] = useState(String(project.global.tickRate))
  const [mode, setMode] = useState(project.global.mode)
  const [flatMode, setFlatModeState] = useState(project.flatMode === true)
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
    if ((project.flatMode === true) !== flatMode) {
      setFlatMode(flatMode)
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

          <label className="field-row">
            <span className="field-label">扁平模式</span>
            <span className="field-control">
              <input
                type="checkbox"
                aria-label="扁平模式"
                checked={flatMode}
                disabled={running}
                onChange={(event) => setFlatModeState(event.target.checked)}
              />
            </span>
            <span className="field-help">
              开启后画布上的组件以扁平框展开显示内部结构，可直接选中、拖动、连线和编辑内部元件属性。
            </span>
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
