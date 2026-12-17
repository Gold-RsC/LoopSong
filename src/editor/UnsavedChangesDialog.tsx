import { useEffect } from 'react'
import { useDialogFocus } from '../lib/useDialogFocus'

interface UnsavedChangesDialogProps {
  message?: string
  busy?: boolean
  onSave: () => void
  onDiscard: () => void
  onCancel: () => void
}

export default function UnsavedChangesDialog({
  message,
  busy = false,
  onSave,
  onDiscard,
  onCancel,
}: UnsavedChangesDialogProps) {
  const dialogRef = useDialogFocus<HTMLDivElement>()

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busy) {
        event.preventDefault()
        onCancel()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [busy, onCancel])

  return (
    <div
      className="modal-backdrop unsaved-dialog-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) {
          onCancel()
        }
      }}
    >
      <div
        ref={dialogRef}
        className="modal modal-small confirm-dialog unsaved-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="unsaved-dialog-title"
        aria-describedby="unsaved-dialog-message"
        data-testid="unsaved-dialog"
      >
        <header className="modal-header">
          <h2 id="unsaved-dialog-title">未保存修改</h2>
          <button
            className="icon-btn"
            type="button"
            onClick={onCancel}
            aria-label="关闭"
            disabled={busy}
          >
            ✕
          </button>
        </header>
        <div className="modal-body">
          <p id="unsaved-dialog-message">
            {message ?? '当前工程有未保存修改。继续操作前是否先保存？'}
          </p>
        </div>
        <footer className="modal-footer">
          <button className="btn" type="button" data-autofocus onClick={onCancel} disabled={busy}>
            取消
          </button>
          <button className="btn btn-danger" type="button" onClick={onDiscard} disabled={busy}>
            不保存
          </button>
          <button className="btn btn-primary" type="button" onClick={onSave} disabled={busy}>
            {busy ? '保存中…' : '保存'}
          </button>
        </footer>
      </div>
    </div>
  )
}
