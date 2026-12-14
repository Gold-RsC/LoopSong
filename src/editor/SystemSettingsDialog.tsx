import { useEffect, useState } from 'react'
import { useThemeStore, type Theme } from '../store/themeStore'
import { useViewStore, type EdgeStyle } from '../store/viewStore'

interface SystemSettingsDialogProps {
  open: boolean
  onClose: () => void
}

interface SystemSettingsContentProps {
  onClose: () => void
}

const THEME_OPTIONS: Array<{ value: Theme; label: string; description: string }> = [
  { value: 'dark', label: '暗色模式', description: '深色画布，适合长时间调试' },
  { value: 'light', label: '亮色模式', description: '明亮界面，适合白天查看' },
]

const EDGE_OPTIONS: Array<{
  value: EdgeStyle
  label: string
  description: string
  path: string
}> = [
  {
    value: 'orthogonal',
    label: '正交避障',
    description: '横平竖直，自动绕开元件',
    path: 'M 70 26 L 100 26 Q 110 26 110 36 L 110 42 Q 110 52 120 52 L 150 52',
  },
  {
    value: 'default',
    label: '原始曲线',
    description: 'React Flow 默认贝塞尔曲线',
    path: 'M 70 26 C 114 26 104 52 150 52',
  },
]

function ThemePreview({ theme }: { theme: Theme }) {
  return (
    <div className={`theme-preview theme-preview-${theme}`} aria-hidden="true">
      <div className="theme-preview-top">
        <span />
        <span />
        <span />
      </div>
      <div className="theme-preview-body">
        <div className="theme-preview-side">
          <i />
          <i />
          <i />
        </div>
        <div className="theme-preview-canvas">
          <span className="theme-preview-node theme-preview-node-a" />
          <span className="theme-preview-node theme-preview-node-b" />
          <span className="theme-preview-wire" />
        </div>
      </div>
    </div>
  )
}

function EdgePreview({ path }: { path: string }) {
  return (
    <div className="edge-preview" aria-hidden="true">
      <svg viewBox="0 0 220 78" role="presentation">
        <rect className="edge-preview-node" x="20" y="14" width="50" height="24" rx="5" />
        <rect className="edge-preview-node" x="150" y="40" width="50" height="24" rx="5" />
        <circle className="edge-preview-port" cx="70" cy="26" r="3" />
        <circle className="edge-preview-port" cx="150" cy="52" r="3" />
        <path className="edge-preview-wire" d={path} />
      </svg>
    </div>
  )
}

function SystemSettingsContent({ onClose }: SystemSettingsContentProps) {
  const theme = useThemeStore((state) => state.theme)
  const setTheme = useThemeStore((state) => state.setTheme)
  const edgeStyle = useViewStore((state) => state.edgeStyle)
  const showGrid = useViewStore((state) => state.showGrid)
  const snapToGrid = useViewStore((state) => state.snapToGrid)
  const showMiniMap = useViewStore((state) => state.showMiniMap)
  const reduceMotion = useViewStore((state) => state.reduceMotion)
  const setEdgeStyle = useViewStore((state) => state.setEdgeStyle)
  const setShowGrid = useViewStore((state) => state.setShowGrid)
  const setSnapToGrid = useViewStore((state) => state.setSnapToGrid)
  const setShowMiniMap = useViewStore((state) => state.setShowMiniMap)
  const setReduceMotion = useViewStore((state) => state.setReduceMotion)

  const [nextTheme, setNextTheme] = useState<Theme>(theme)
  const [nextEdgeStyle, setNextEdgeStyle] = useState<EdgeStyle>(edgeStyle)
  const [nextShowGrid, setNextShowGrid] = useState(showGrid)
  const [nextSnapToGrid, setNextSnapToGrid] = useState(snapToGrid)
  const [nextShowMiniMap, setNextShowMiniMap] = useState(showMiniMap)
  const [nextReduceMotion, setNextReduceMotion] = useState(reduceMotion)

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
    setTheme(nextTheme)
    setEdgeStyle(nextEdgeStyle)
    setShowGrid(nextShowGrid)
    setSnapToGrid(nextSnapToGrid)
    setShowMiniMap(nextShowMiniMap)
    setReduceMotion(nextReduceMotion)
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
        className="modal modal-system"
        role="dialog"
        aria-modal="true"
        aria-labelledby="system-settings-title"
      >
        <header className="modal-header">
          <h2 id="system-settings-title">系统设置</h2>
          <button className="icon-btn" type="button" onClick={onClose} aria-label="关闭">
            ✕
          </button>
        </header>

        <div className="modal-body settings-body">
          <p className="settings-note">以下偏好仅保存在本机浏览器，不会写入工程文件。</p>

          <section className="settings-section">
            <h3>界面主题</h3>
            <div className="preview-options">
              {THEME_OPTIONS.map((option) => {
                const selected = nextTheme === option.value
                return (
                  <button
                    key={option.value}
                    type="button"
                    className={`preview-option${selected ? ' is-selected' : ''}`}
                    aria-pressed={selected}
                    data-testid={`theme-option-${option.value}`}
                    onClick={() => setNextTheme(option.value)}
                  >
                    <ThemePreview theme={option.value} />
                    <span className="preview-option-title">{option.label}</span>
                    <span className="preview-option-desc">{option.description}</span>
                  </button>
                )
              })}
            </div>
          </section>

          <section className="settings-section">
            <h3>连线样式</h3>
            <div className="preview-options">
              {EDGE_OPTIONS.map((option) => {
                const selected = nextEdgeStyle === option.value
                return (
                  <button
                    key={option.value}
                    type="button"
                    className={`preview-option${selected ? ' is-selected' : ''}`}
                    aria-pressed={selected}
                    data-testid={`edge-style-option-${option.value}`}
                    onClick={() => setNextEdgeStyle(option.value)}
                  >
                    <EdgePreview path={option.path} />
                    <span className="preview-option-title">{option.label}</span>
                    <span className="preview-option-desc">{option.description}</span>
                  </button>
                )
              })}
            </div>
          </section>

          <section className="settings-section">
            <h3>画布与交互</h3>
            <div className="settings-toggle-list">
              <label className="settings-toggle">
                <span className="settings-toggle-copy">
                  <strong>显示画布点阵网格</strong>
                  <small>关闭后画布背景保持纯色</small>
                </span>
                <input
                  type="checkbox"
                  checked={nextShowGrid}
                  onChange={(event) => setNextShowGrid(event.target.checked)}
                />
              </label>
              <label className="settings-toggle">
                <span className="settings-toggle-copy">
                  <strong>拖拽吸附 16px 网格</strong>
                  <small>关闭后可自由摆放节点</small>
                </span>
                <input
                  type="checkbox"
                  checked={nextSnapToGrid}
                  onChange={(event) => setNextSnapToGrid(event.target.checked)}
                />
              </label>
              <label className="settings-toggle">
                <span className="settings-toggle-copy">
                  <strong>显示画布小地图</strong>
                  <small>在右上角显示整体导航缩略图</small>
                </span>
                <input
                  type="checkbox"
                  checked={nextShowMiniMap}
                  onChange={(event) => setNextShowMiniMap(event.target.checked)}
                />
              </label>
              <label className="settings-toggle">
                <span className="settings-toggle-copy">
                  <strong>减少动态效果</strong>
                  <small>缩短界面过渡与弹窗动画</small>
                </span>
                <input
                  type="checkbox"
                  checked={nextReduceMotion}
                  onChange={(event) => setNextReduceMotion(event.target.checked)}
                />
              </label>
            </div>
          </section>
        </div>

        <footer className="modal-footer">
          <button className="btn" type="button" onClick={onClose}>
            取消
          </button>
          <button className="btn btn-primary" type="button" onClick={apply}>
            应用
          </button>
        </footer>
      </div>
    </div>
  )
}

export default function SystemSettingsDialog({ open, onClose }: SystemSettingsDialogProps) {
  if (!open) {
    return null
  }
  return <SystemSettingsContent onClose={onClose} />
}
