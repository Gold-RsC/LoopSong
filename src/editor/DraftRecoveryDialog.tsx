import { useEffect } from 'react'
import { useDialogFocus } from '../lib/useDialogFocus'
import type { DraftSummary } from '../store/fileStorage'

interface DraftRecoveryDialogProps {
  activeDraft: DraftSummary | null
  backups: DraftSummary[]
  onRestoreActive: () => void
  onRestoreBackup: (id: string) => void
  onDiscardActive: () => void
  onClose: () => void
}

function formatDraftTime(timestamp: number): string {
  return new Date(timestamp).toLocaleString([], {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function sourceLabel(source: DraftSummary['source']): string {
  switch (source) {
    case 'file':
      return '本地文件'
    case 'example':
      return '示例工程'
    case 'tutorial':
      return '教程工程'
    case 'recent':
      return '最近工程'
    default:
      return '未命名工程'
  }
}

export default function DraftRecoveryDialog({
  activeDraft,
  backups,
  onRestoreActive,
  onRestoreBackup,
  onDiscardActive,
  onClose,
}: DraftRecoveryDialogProps) {
  const dialogRef = useDialogFocus<HTMLDivElement>()

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [onClose])

  const empty = !activeDraft && backups.length === 0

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
        className="modal draft-recovery-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="draft-recovery-title"
        data-testid="draft-recovery-dialog"
      >
        <header className="modal-header">
          <h2 id="draft-recovery-title">恢复草稿与备份</h2>
          <button className="icon-btn" type="button" onClick={onClose} aria-label="关闭">
            ✕
          </button>
        </header>
        <div className="modal-body">
          {empty ? (
            <p className="draft-recovery-empty">当前没有可恢复的草稿或自动备份。</p>
          ) : (
            <div className="draft-recovery-list">
              {activeDraft && (
                <article className="draft-recovery-item is-active">
                  <div className="draft-recovery-copy">
                    <strong>当前草稿 · {activeDraft.projectName}</strong>
                    <span>
                      {formatDraftTime(activeDraft.savedAt)} · {sourceLabel(activeDraft.source)}
                      {activeDraft.fileName ? ` · ${activeDraft.fileName}` : ''}
                    </span>
                  </div>
                  <div className="draft-recovery-actions">
                    <button className="btn btn-small" type="button" onClick={onDiscardActive}>
                      丢弃
                    </button>
                    <button
                      className="btn btn-small btn-primary"
                      type="button"
                      data-testid="recovery-dialog-restore-active"
                      onClick={onRestoreActive}
                    >
                      恢复
                    </button>
                  </div>
                </article>
              )}
              {backups.map((backup) => (
                <article className="draft-recovery-item" key={backup.id}>
                  <div className="draft-recovery-copy">
                    <strong>自动备份 · {backup.projectName}</strong>
                    <span>
                      {formatDraftTime(backup.savedAt)} · {sourceLabel(backup.source)}
                      {backup.fileName ? ` · ${backup.fileName}` : ''}
                    </span>
                  </div>
                  <div className="draft-recovery-actions">
                    <button
                      className="btn btn-small"
                      type="button"
                      data-testid={`recovery-restore-backup-${backup.id}`}
                      onClick={() => onRestoreBackup(backup.id)}
                    >
                      恢复此备份
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
        <footer className="modal-footer">
          <button className="btn" type="button" onClick={onClose}>
            关闭
          </button>
        </footer>
      </div>
    </div>
  )
}
