import { useEffect } from 'react'

interface AboutDialogProps {
  open: boolean
  onClose: () => void
}

const components = [
  { name: 'React / React DOM', license: 'MIT', url: 'https://react.dev/' },
  { name: 'React Flow', license: 'MIT', url: 'https://reactflow.dev/' },
  { name: 'Zustand', license: 'MIT', url: 'https://github.com/pmndrs/zustand' },
  { name: 'Immer', license: 'MIT', url: 'https://immerjs.github.io/immer/' },
  { name: 'zod', license: 'MIT', url: 'https://zod.dev/' },
  { name: 'uPlot', license: 'MIT', url: 'https://github.com/leeoniya/uPlot' },
  { name: 'Comlink', license: 'Apache-2.0', url: 'https://github.com/GoogleChromeLabs/comlink' },
  { name: 'seedrandom', license: 'MIT', url: 'https://github.com/davidbau/seedrandom' },
  { name: 'Vite', license: 'MIT', url: 'https://vite.dev/' },
  { name: 'TypeScript', license: 'Apache-2.0', url: 'https://www.typescriptlang.org/' },
  { name: 'Vitest', license: 'MIT', url: 'https://vitest.dev/' },
  { name: 'Playwright', license: 'Apache-2.0', url: 'https://playwright.dev/' },
  { name: 'ESLint', license: 'MIT', url: 'https://eslint.org/' },
  { name: 'Prettier', license: 'MIT', url: 'https://prettier.io/' },
]

export default function AboutDialog({ open, onClose }: AboutDialogProps) {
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
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="about-title">
        <header className="modal-header">
          <h2 id="about-title">关于 / 开源致谢</h2>
          <button className="icon-btn" type="button" onClick={onClose} aria-label="关闭">
            ✕
          </button>
        </header>

        <div className="modal-body">
          <p className="modal-lead">
            <strong>控制系统仿真器</strong> v{__APP_VERSION__} · 浏览器端可视化控制仿真与调参工具
          </p>
          <p className="muted">
            当前处于 M2（Worker 引擎 / 示波器）阶段，控制器与被控对象将在后续里程碑接入。
          </p>

          <h3>许可证</h3>
          <p>
            本项目以 <strong>MIT</strong> 许可证开源，完整许可证见仓库根目录 <code>LICENSE</code>。
          </p>

          <h3>第三方组件</h3>
          <table className="license-table">
            <thead>
              <tr>
                <th>组件</th>
                <th>许可证</th>
                <th>链接</th>
              </tr>
            </thead>
            <tbody>
              {components.map((component) => (
                <tr key={component.name}>
                  <td>{component.name}</td>
                  <td>
                    <span className="license-tag">{component.license}</span>
                  </td>
                  <td>
                    <a href={component.url} target="_blank" rel="noreferrer">
                      {component.url.replace(/^https?:\/\//, '')}
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          <p className="muted">
            完整清单（含构建 / 测试工具与许可证全文）见 <code>THIRD_PARTY_NOTICES.md</code> 与{' '}
            <code>LICENSES/</code>；M6 将把完整列表内嵌到本页。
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
