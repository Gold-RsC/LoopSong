import { useEffect, useState } from 'react'
import { useEngineStore } from '../store/engineStore'
import { useProjectStore } from '../store/projectStore'
import { useViewStore, type EdgeStyle } from '../store/viewStore'

interface ProjectSettingsDialogProps {
  open: boolean
  onClose: () => void
}

interface ProjectSettingsContentProps {
  onClose: () => void
}

function ProjectSettingsContent({ onClose }: ProjectSettingsContentProps) {
  const project = useProjectStore((state) => state.project)
  const setGlobal = useProjectStore((state) => state.setGlobal)
  const setMetaName = useProjectStore((state) => state.setMetaName)
  const running = useEngineStore((state) => state.status.running)
  const edgeStyle = useViewStore((state) => state.edgeStyle)
  const setEdgeStyle = useViewStore((state) => state.setEdgeStyle)

  const [name, setName] = useState(project.meta.name)
  const [tickRate, setTickRate] = useState(String(project.global.tickRate))
  const [mode, setMode] = useState(project.global.mode)
  const [nextEdgeStyle, setNextEdgeStyle] = useState<EdgeStyle>(edgeStyle)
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
    if (nextEdgeStyle !== edgeStyle) {
      setEdgeStyle(nextEdgeStyle)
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
            <span className="field-help">默认 20000；1 s 墙钟需按顺序完成该数量 tick。</span>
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
            <span className="field-label">连线样式</span>
            <span className="field-control">
              <select
                className="field-input"
                value={nextEdgeStyle}
                onChange={(event) => setNextEdgeStyle(event.target.value as EdgeStyle)}
              >
                <option value="orthogonal">正交避障（自动绕开元件）</option>
                <option value="default">原始曲线（React Flow 默认）</option>
              </select>
            </span>
            <span className="field-help">
              仅影响画布显示；保存在本机浏览器设置中，不写入工程文件。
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
