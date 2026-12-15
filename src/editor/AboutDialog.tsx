import { useEffect } from 'react'
import { useDialogFocus } from '../lib/useDialogFocus'
import { thirdPartyComponents } from '../about/thirdParty'

interface AboutDialogProps {
  open: boolean
  onClose: () => void
}

export default function AboutDialog({ open, onClose }: AboutDialogProps) {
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
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="about-title"
      >
        <header className="modal-header">
          <h2 id="about-title">关于 / 开源致谢</h2>
          <button className="icon-btn" type="button" onClick={onClose} aria-label="关闭">
            ✕
          </button>
        </header>

        <div className="modal-body">
          <p className="modal-lead">
            <strong>LoopSong</strong> v{__APP_VERSION__} · 浏览器端控制系统建模、仿真与调参工作台
          </p>
          <p className="muted">当前处于 M6（性能 / 测试 / 文档）阶段，已完成 MVP 功能与验收。</p>

          <h3>许可证</h3>
          <p>
            本项目以 <strong>MIT</strong> 许可证开源，完整许可证见仓库根目录 <code>LICENSE</code>。
          </p>

          <h3>第三方组件（{thirdPartyComponents.length}）</h3>
          <table className="license-table">
            <thead>
              <tr>
                <th>组件</th>
                <th>版本</th>
                <th>许可证</th>
                <th>来源</th>
              </tr>
            </thead>
            <tbody>
              {thirdPartyComponents.map((component) => (
                <tr key={`${component.name}@${component.version}`}>
                  <td>{component.name}</td>
                  <td className="license-version">{component.version}</td>
                  <td>
                    <span className="license-tag">{component.license}</span>
                  </td>
                  <td>
                    <a href={component.source} target="_blank" rel="noreferrer">
                      {component.source.replace(/^https?:\/\//, '')}
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          <p className="muted">
            本表由 <code>npm run notices</code>{' '}
            从安装包元数据自动生成，覆盖运行时依赖（含传递依赖）与直接构建 / 测试工具。许可证全文见{' '}
            <code>THIRD_PARTY_NOTICES.md</code> 与 <code>LICENSES/</code>；全量依赖审计由{' '}
            <code>npm run license:check</code> 执行。
          </p>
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
