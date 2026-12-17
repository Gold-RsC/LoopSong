import { useEffect } from 'react'
import type { ConflictDecision, FileConflictInfo } from '../store/fileStore'
import { useDialogFocus } from '../lib/useDialogFocus'

interface FileConflictDialogProps {
  info: FileConflictInfo
  onDecision: (decision: ConflictDecision) => void
}

function formatModified(timestamp: number): string {
  return new Date(timestamp).toLocaleString([], {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
}

export default function FileConflictDialog({ info, onDecision }: FileConflictDialogProps) {
  const dialogRef = useDialogFocus<HTMLDivElement>()

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onDecision('cancel')
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [onDecision])

  return (
    <div
      className="modal-backdrop unsaved-dialog-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onDecision('cancel')
        }
      }}
    >
      <div
        ref={dialogRef}
        className="modal modal-small conflict-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="conflict-dialog-title"
        aria-describedby="conflict-dialog-message"
        data-testid="file-conflict-dialog"
      >
        <header className="modal-header">
          <h2 id="conflict-dialog-title">文件已在外部修改</h2>
          <button
            className="icon-btn"
            type="button"
            onClick={() => onDecision('cancel')}
            aria-label="关闭"
          >
            ✕
          </button>
        </header>
        <div className="modal-body">
          <p id="conflict-dialog-message">
            本地文件「{info.fileName}」在磁盘上已被其他程序修改（本工程记录{' '}
            {formatModified(info.lastKnownModified)}，当前文件{' '}
            {formatModified(info.externalModified)}
            ）。直接覆盖会丢失外部修改。
          </p>
        </div>
        <footer className="modal-footer">
          <button className="btn" type="button" data-autofocus onClick={() => onDecision('cancel')}>
            取消
          </button>
          <button className="btn" type="button" onClick={() => onDecision('save-as')}>
            另存为
          </button>
          <button className="btn btn-danger" type="button" onClick={() => onDecision('overwrite')}>
            覆盖保存
          </button>
        </footer>
      </div>
    </div>
  )
}
