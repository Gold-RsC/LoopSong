import { useEffect } from 'react'
import { useDialogFocus } from '../lib/useDialogFocus'
import { exampleProjects } from '../examples/library'
import type { Project } from '../schema/project'

interface ExampleLibraryDialogProps {
  open: boolean
  onClose: () => void
  onLoad: (project: Project) => void
}

export default function ExampleLibraryDialog({ open, onClose, onLoad }: ExampleLibraryDialogProps) {
  const dialogRef = useDialogFocus<HTMLDivElement>(open)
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
        className="modal example-library"
        role="dialog"
        aria-modal="true"
        aria-labelledby="examples-title"
      >
        <header className="modal-header">
          <h2 id="examples-title">示例库 · 电赛搭法</h2>
          <button className="icon-btn" type="button" onClick={onClose} aria-label="关闭">
            ✕
          </button>
        </header>

        <div className="modal-body">
          <p className="muted">选择一个示例载入画布。所有工程均可直接运行、保存或继续修改参数。</p>
          <div className="example-grid">
            {exampleProjects.map((example) => (
              <article className="example-card" key={example.id}>
                <div className="example-card-body">
                  <h3>{example.name}</h3>
                  <p>{example.description}</p>
                </div>
                <button
                  className="btn btn-small btn-primary"
                  type="button"
                  onClick={() => onLoad(example.create())}
                >
                  载入 {example.name}
                </button>
              </article>
            ))}
          </div>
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
