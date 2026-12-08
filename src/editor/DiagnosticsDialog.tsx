import { useEffect } from 'react'
import { useEngineStore } from '../store/engineStore'
import { useProjectStore } from '../store/projectStore'

interface DiagnosticsDialogProps {
  open: boolean
  onClose: () => void
}

export default function DiagnosticsDialog({ open, onClose }: DiagnosticsDialogProps) {
  const issues = useEngineStore((state) => state.issues)
  const blocks = useProjectStore((state) => state.project.blocks)

  useEffect(() => {
    if (!open) {
      return
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [open, onClose])

  if (!open) {
    return null
  }

  const blockNames = new Map(blocks.map((block) => [block.id, block.name]))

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
        aria-labelledby="diagnostics-title"
      >
        <header className="modal-header">
          <h2 id="diagnostics-title">工程诊断</h2>
          <button className="icon-btn" type="button" onClick={onClose} aria-label="关闭">
            ✕
          </button>
        </header>

        <div className="modal-body">
          {issues.length === 0 ? (
            <p className="muted">没有发现问题。</p>
          ) : (
            <ul className="diagnostics-list">
              {issues.map((issue, index) => (
                <li
                  key={`${issue.message}-${index}`}
                  className={`diagnostic-item diagnostic-${issue.severity}`}
                >
                  <span className="diagnostic-level">
                    {issue.severity === 'error' ? '错误' : '警告'}
                  </span>
                  <span className="diagnostic-body">
                    {issue.blockId && blockNames.get(issue.blockId) && (
                      <strong>{blockNames.get(issue.blockId)}：</strong>
                    )}
                    {issue.message}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <footer className="modal-footer">
          <button className="btn btn-primary" type="button" onClick={onClose}>
            关闭
          </button>
        </footer>
      </div>
    </div>
  )
}
