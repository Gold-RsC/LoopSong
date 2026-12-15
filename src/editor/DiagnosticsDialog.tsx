import { useEffect } from 'react'
import { useDialogFocus } from '../lib/useDialogFocus'
import { useEngineStore } from '../store/engineStore'
import { useProjectStore } from '../store/projectStore'

interface DiagnosticsDialogProps {
  open: boolean
  onClose: () => void
}

export default function DiagnosticsDialog({ open, onClose }: DiagnosticsDialogProps) {
  const dialogRef = useDialogFocus<HTMLDivElement>(open)
  const issues = useEngineStore((state) => state.issues)
  const runtimeIssue = useEngineStore((state) => state.status.errorIssue)
  const blocks = useProjectStore((state) => state.project.blocks)
  const allIssues = runtimeIssue ? [runtimeIssue, ...issues] : issues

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
        ref={dialogRef}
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
          {runtimeIssue && (
            <p className="field-help">
              仿真运行已停止。运行错误会标出出错元件、端口、tick，并附带当时的输入与参数；修改后请点击「复位」再重新运行。
            </p>
          )}
          {allIssues.length === 0 ? (
            <p className="muted">没有发现问题。</p>
          ) : (
            <ul className="diagnostics-list">
              {allIssues.map((issue, index) => (
                <li
                  key={`${issue.source ?? 'compile'}-${issue.message}-${index}`}
                  className={`diagnostic-item diagnostic-${issue.severity}${
                    issue.source === 'runtime' ? ' diagnostic-runtime' : ''
                  }`}
                >
                  <span className="diagnostic-level">
                    {issue.severity === 'error' ? '错误' : '警告'}
                  </span>
                  <span className="diagnostic-body">
                    {issue.source !== 'runtime' &&
                      issue.blockId &&
                      blockNames.get(issue.blockId) && (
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
