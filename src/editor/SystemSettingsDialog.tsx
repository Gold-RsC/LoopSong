import { useEffect, useState } from 'react'
import { useDialogFocus } from '../lib/useDialogFocus'
import {
  detectLayoutPreset,
  LAYOUT_PRESETS,
  useLayoutStore,
  type LayoutPreset,
} from '../store/layoutStore'
import { useThemeStore, type Theme } from '../store/themeStore'
import { useFileStore } from '../store/fileStore'
import { getFileStorageEstimate } from '../store/fileStorage'
import { useViewStore, type EdgeStyle } from '../store/viewStore'

interface SystemSettingsDialogProps {
  open: boolean
  onClose: () => void
}

interface SystemSettingsContentProps {
  onClose: () => void
}

type CanvasOptionKey = 'grid' | 'snap' | 'minimap' | 'motion' | 'zoom' | 'unsaved'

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

const LAYOUT_OPTIONS: Array<{
  value: LayoutPreset
  label: string
  description: string
}> = [
  { value: 'edit', label: '编辑模式', description: '展开库与属性，收起示波器' },
  { value: 'debug', label: '调试模式', description: '展开属性与示波器，收起库' },
  { value: 'canvas', label: '专注画布', description: '收起两侧面板与示波器' },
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

function CanvasOptionPreview({ option, active }: { option: CanvasOptionKey; active: boolean }) {
  if (option === 'grid') {
    return (
      <div
        className={`option-preview option-preview-grid${active ? ' is-on' : ''}`}
        aria-hidden="true"
      >
        <svg viewBox="0 0 220 78" role="presentation">
          <rect
            className="option-node option-node-accent"
            x={34}
            y={18}
            width={40}
            height={20}
            rx={5}
          />
          <rect className="option-node" x={142} y={40} width={40} height={20} rx={5} />
          <path className="option-wire" d="M 74 28 L 102 28 L 102 50 L 142 50" />
        </svg>
      </div>
    )
  }
  if (option === 'snap') {
    return (
      <div
        className={`option-preview option-preview-snap${active ? ' is-on' : ''}`}
        aria-hidden="true"
      >
        <svg viewBox="0 0 220 78" role="presentation">
          <line className="option-guide" x1={98} x2={98} y1={6} y2={72} />
          <line className="option-guide" x1={14} x2={206} y1={42} y2={42} />
          <rect
            className="option-node option-node-accent"
            x={active ? 84 : 92}
            y={active ? 35 : 26}
            width={28}
            height={14}
            rx={4}
          />
          <rect
            className="option-node"
            x={active ? 126 : 132}
            y={active ? 35 : 46}
            width={28}
            height={14}
            rx={4}
          />
          {active && (
            <>
              <circle className="option-snap-dot" cx={98} cy={42} r={2.5} />
              <circle className="option-snap-dot" cx={140} cy={42} r={2.5} />
            </>
          )}
        </svg>
      </div>
    )
  }
  if (option === 'minimap') {
    return (
      <div
        className={`option-preview option-preview-minimap${active ? ' is-on' : ''}`}
        aria-hidden="true"
      >
        <svg viewBox="0 0 220 78" role="presentation">
          <rect
            className="option-node option-node-accent"
            x={28}
            y={22}
            width={38}
            height={18}
            rx={4}
          />
          <rect className="option-node" x={82} y={34} width={38} height={18} rx={4} />
          <rect className="option-node" x={132} y={48} width={38} height={18} rx={4} />
          <g className="option-minimap">
            <rect className="option-minimap-box" x={156} y={8} width={54} height={32} rx={4} />
            <rect className="option-minimap-node" x={163} y={15} width={12} height={5} rx={1.5} />
            <rect className="option-minimap-node" x={179} y={21} width={12} height={5} rx={1.5} />
            <rect className="option-minimap-node" x={193} y={27} width={11} height={5} rx={1.5} />
          </g>
        </svg>
      </div>
    )
  }
  if (option === 'unsaved') {
    return (
      <div
        className={`option-preview option-preview-unsaved${active ? ' is-on' : ''}`}
        aria-hidden="true"
      >
        <svg viewBox="0 0 220 78" role="presentation">
          <rect className="option-window" x={48} y={14} width={102} height={48} rx={6} />
          <line className="option-window-bar" x1={48} y1={25} x2={150} y2={25} />
          <circle className="option-window-dot" cx={56} cy={19.5} r={1.8} />
          <circle className="option-window-dot" cx={62} cy={19.5} r={1.8} />
          <path className="option-refresh" d="M 86 38 A 13 13 0 1 1 102 49" />
          <path className="option-refresh-arrow" d="M 80 34 L 86 39 L 92 33" />
          <g className="option-warning-group">
            <path className="option-warning" d="M 158 18 L 174 45 L 142 45 Z" />
            <line className="option-warning-mark" x1={158} y1={26} x2={158} y2={36} />
            <circle className="option-warning-dot" cx={158} cy={40.5} r={1.6} />
          </g>
        </svg>
      </div>
    )
  }
  if (option === 'zoom') {
    return (
      <div
        className={`option-preview option-preview-zoom${active ? ' is-on' : ''}`}
        aria-hidden="true"
      >
        <svg viewBox="0 0 220 78" role="presentation">
          <rect className="option-mouse" x={44} y={20} width={26} height={38} rx={13} />
          <line className="option-mouse-wheel" x1={57} y1={27} x2={57} y2={36} />
          <circle className="option-zoom-ring" cx={116} cy={38} r={15} />
          <line className="option-zoom-handle" x1={127} y1={49} x2={140} y2={62} />
          <g className="option-zoom-arrows">
            <line x1={104} y1={38} x2={128} y2={38} />
            <path d="M 109 33 L 104 38 L 109 43" />
            <path d="M 123 33 L 128 38 L 123 43" />
          </g>
        </svg>
      </div>
    )
  }
  return (
    <div
      className={`option-preview option-preview-motion${active ? ' is-on' : ''}`}
      aria-hidden="true"
    >
      <svg viewBox="0 0 220 78" role="presentation">
        <g className="option-motion-trail">
          <line x1={54} y1={39} x2={134} y2={39} />
          <line x1={72} y1={27} x2={124} y2={27} />
          <line x1={86} y1={51} x2={112} y2={51} />
        </g>
        <circle className="option-motion-dot" cx={150} cy={39} r={9} />
        <rect
          className="option-node option-node-accent"
          x={156}
          y={29}
          width={38}
          height={20}
          rx={5}
        />
      </svg>
    </div>
  )
}

function LayoutPresetPreview({ preset }: { preset: LayoutPreset }) {
  const layout = LAYOUT_PRESETS[preset]
  return (
    <div className="layout-preview" aria-hidden="true">
      <div className="layout-preview-body">
        {!layout.libraryCollapsed && <span className="layout-preview-pane lp-library" />}
        <span className="layout-preview-pane lp-canvas" />
        {!layout.inspectorCollapsed && <span className="layout-preview-pane lp-inspector" />}
      </div>
      {!layout.scopeCollapsed && <span className="layout-preview-pane lp-scope" />}
    </div>
  )
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

function SystemSettingsContent({ onClose }: SystemSettingsContentProps) {
  const dialogRef = useDialogFocus<HTMLDivElement>()
  const theme = useThemeStore((state) => state.theme)
  const setTheme = useThemeStore((state) => state.setTheme)
  const edgeStyle = useViewStore((state) => state.edgeStyle)
  const showGrid = useViewStore((state) => state.showGrid)
  const snapToGrid = useViewStore((state) => state.snapToGrid)
  const showMiniMap = useViewStore((state) => state.showMiniMap)
  const reduceMotion = useViewStore((state) => state.reduceMotion)
  const warnBeforeUnload = useViewStore((state) => state.warnBeforeUnload)
  const autoDraftEnabled = useViewStore((state) => state.autoDraftEnabled)
  const zoomOnScroll = useViewStore((state) => state.zoomOnScroll)
  const setEdgeStyle = useViewStore((state) => state.setEdgeStyle)
  const setShowGrid = useViewStore((state) => state.setShowGrid)
  const setSnapToGrid = useViewStore((state) => state.setSnapToGrid)
  const setShowMiniMap = useViewStore((state) => state.setShowMiniMap)
  const setReduceMotion = useViewStore((state) => state.setReduceMotion)
  const setWarnBeforeUnload = useViewStore((state) => state.setWarnBeforeUnload)
  const setAutoDraftEnabled = useViewStore((state) => state.setAutoDraftEnabled)
  const setZoomOnScroll = useViewStore((state) => state.setZoomOnScroll)
  const recentProjects = useFileStore((state) => state.recent)
  const activeDraft = useFileStore((state) => state.activeDraft)
  const backups = useFileStore((state) => state.backups)
  const clearRecentProjects = useFileStore((state) => state.clearRecentProjects)
  const clearDraftHistory = useFileStore((state) => state.clearDraftHistory)
  const libraryCollapsed = useLayoutStore((state) => state.libraryCollapsed)
  const inspectorCollapsed = useLayoutStore((state) => state.inspectorCollapsed)
  const scopeCollapsed = useLayoutStore((state) => state.scopeCollapsed)
  const applyLayoutPreset = useLayoutStore((state) => state.applyLayoutPreset)
  const resetLayout = useLayoutStore((state) => state.resetLayout)

  const [nextTheme, setNextTheme] = useState<Theme>(theme)
  const [nextEdgeStyle, setNextEdgeStyle] = useState<EdgeStyle>(edgeStyle)
  const [nextShowGrid, setNextShowGrid] = useState(showGrid)
  const [nextSnapToGrid, setNextSnapToGrid] = useState(snapToGrid)
  const [nextShowMiniMap, setNextShowMiniMap] = useState(showMiniMap)
  const [nextReduceMotion, setNextReduceMotion] = useState(reduceMotion)
  const [nextWarnBeforeUnload, setNextWarnBeforeUnload] = useState(warnBeforeUnload)
  const [nextAutoDraftEnabled, setNextAutoDraftEnabled] = useState(autoDraftEnabled)
  const [nextZoomOnScroll, setNextZoomOnScroll] = useState(zoomOnScroll)
  const [pendingClear, setPendingClear] = useState<'recent' | 'drafts' | null>(null)
  const [storageUsage, setStorageUsage] = useState<number | null>(null)
  const [resetLayoutRequested, setResetLayoutRequested] = useState(false)
  const [nextLayoutPreset, setNextLayoutPreset] = useState<LayoutPreset | null>(() =>
    detectLayoutPreset({ libraryCollapsed, inspectorCollapsed, scopeCollapsed }),
  )
  const [layoutPresetTouched, setLayoutPresetTouched] = useState(false)

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [onClose])

  useEffect(() => {
    let cancelled = false
    void getFileStorageEstimate().then((estimate) => {
      if (!cancelled) {
        setStorageUsage(estimate?.usage ?? null)
      }
    })
    return () => {
      cancelled = true
    }
  }, [activeDraft?.savedAt, backups.length, recentProjects.length])

  const handleConfirmClear = async () => {
    const target = pendingClear
    setPendingClear(null)
    if (target === 'recent') {
      await clearRecentProjects()
    } else if (target === 'drafts') {
      await clearDraftHistory()
    }
    const estimate = await getFileStorageEstimate()
    setStorageUsage(estimate?.usage ?? null)
  }

  const canvasOptions: Array<{
    key: CanvasOptionKey
    label: string
    description: string
    active: boolean
    onToggle: () => void
  }> = [
    {
      key: 'grid',
      label: '点阵网格',
      description: '画布背景显示点阵网格，关闭后保持纯色',
      active: nextShowGrid,
      onToggle: () => setNextShowGrid((value) => !value),
    },
    {
      key: 'snap',
      label: '网格吸附',
      description: '拖拽元件时吸附到 16px 网格',
      active: nextSnapToGrid,
      onToggle: () => setNextSnapToGrid((value) => !value),
    },
    {
      key: 'minimap',
      label: '画布小地图',
      description: '在右上角显示整体导航缩略图',
      active: nextShowMiniMap,
      onToggle: () => setNextShowMiniMap((value) => !value),
    },
    {
      key: 'motion',
      label: '减少动态效果',
      description: '缩短界面过渡与弹窗动画',
      active: nextReduceMotion,
      onToggle: () => setNextReduceMotion((value) => !value),
    },
    {
      key: 'zoom',
      label: '滚轮缩放画布',
      description: '在画布上滚动鼠标滚轮缩放视图',
      active: nextZoomOnScroll,
      onToggle: () => setNextZoomOnScroll((value) => !value),
    },
    {
      key: 'unsaved',
      label: '刷新前提醒',
      description: '有未保存修改时，刷新或关闭页面先确认',
      active: nextWarnBeforeUnload,
      onToggle: () => setNextWarnBeforeUnload((value) => !value),
    },
  ]

  const apply = () => {
    setTheme(nextTheme)
    setEdgeStyle(nextEdgeStyle)
    setShowGrid(nextShowGrid)
    setSnapToGrid(nextSnapToGrid)
    setShowMiniMap(nextShowMiniMap)
    setReduceMotion(nextReduceMotion)
    setWarnBeforeUnload(nextWarnBeforeUnload)
    setAutoDraftEnabled(nextAutoDraftEnabled)
    setZoomOnScroll(nextZoomOnScroll)
    if (resetLayoutRequested) {
      resetLayout()
    } else if (layoutPresetTouched && nextLayoutPreset) {
      applyLayoutPreset(nextLayoutPreset)
    }
    onClose()
  }

  const restoreDefaults = () => {
    setNextTheme('dark')
    setNextEdgeStyle('orthogonal')
    setNextShowGrid(true)
    setNextSnapToGrid(true)
    setNextShowMiniMap(true)
    setNextReduceMotion(false)
    setNextWarnBeforeUnload(true)
    setNextAutoDraftEnabled(true)
    setNextZoomOnScroll(true)
    setNextLayoutPreset(null)
    setLayoutPresetTouched(false)
    setResetLayoutRequested(true)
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
            <div className="preview-options">
              {canvasOptions.map((option) => (
                <button
                  key={option.key}
                  type="button"
                  className={`preview-option settings-option-card${option.active ? ' is-selected' : ''}`}
                  aria-pressed={option.active}
                  data-testid={`canvas-option-${option.key}`}
                  onClick={option.onToggle}
                >
                  <CanvasOptionPreview option={option.key} active={option.active} />
                  <span className="settings-option-head">
                    <span className="preview-option-title">{option.label}</span>
                    <span
                      className={`option-switch${option.active ? ' is-on' : ''}`}
                      aria-hidden="true"
                    >
                      <span />
                    </span>
                  </span>
                  <span className="preview-option-desc">{option.description}</span>
                </button>
              ))}
            </div>
          </section>

          <section className="settings-section">
            <h3>工作区布局</h3>
            <div className="preview-options layout-preset-options">
              {LAYOUT_OPTIONS.map((option) => {
                const selected = nextLayoutPreset === option.value
                return (
                  <button
                    key={option.value}
                    type="button"
                    className={`preview-option${selected ? ' is-selected' : ''}`}
                    aria-pressed={selected}
                    data-testid={`layout-preset-${option.value}`}
                    onClick={() => {
                      setNextLayoutPreset(option.value)
                      setLayoutPresetTouched(true)
                      setResetLayoutRequested(false)
                    }}
                  >
                    <LayoutPresetPreview preset={option.value} />
                    <span className="preview-option-title">{option.label}</span>
                    <span className="preview-option-desc">{option.description}</span>
                  </button>
                )
              })}
            </div>
          </section>

          <section className="settings-section settings-local-data">
            <h3>文件与本地数据</h3>
            <div className="settings-local-row">
              <div>
                <span className="preview-option-title">自动草稿</span>
                <p className="preview-option-desc">
                  编辑后约 1 秒自动保存到本机浏览器，意外关闭后可恢复；不会覆盖本地文件
                </p>
              </div>
              <button
                type="button"
                className={`option-switch${nextAutoDraftEnabled ? ' is-on' : ''}`}
                aria-pressed={nextAutoDraftEnabled}
                aria-label="自动草稿"
                data-testid="auto-draft-toggle"
                onClick={() => setNextAutoDraftEnabled((value) => !value)}
              >
                <span />
              </button>
            </div>
            <p className="settings-local-summary" data-testid="local-data-summary">
              最近工程 {recentProjects.length} 条 · 草稿备份 {backups.length} 份
              {activeDraft ? ' · 有当前草稿' : ''}
              {storageUsage !== null ? ` · 本地占用约 ${formatBytes(storageUsage)}` : ''}
            </p>
            <div className="settings-local-actions">
              {pendingClear === null ? (
                <>
                  <button
                    className="btn btn-small"
                    type="button"
                    data-testid="clear-recent-projects"
                    disabled={recentProjects.length === 0}
                    onClick={() => setPendingClear('recent')}
                  >
                    清除最近工程
                  </button>
                  <button
                    className="btn btn-small"
                    type="button"
                    data-testid="clear-draft-data"
                    disabled={!activeDraft && backups.length === 0}
                    onClick={() => setPendingClear('drafts')}
                  >
                    清除自动草稿与备份
                  </button>
                </>
              ) : (
                <div className="settings-local-confirm" role="group" aria-label="确认清除本地数据">
                  <span>
                    {pendingClear === 'recent'
                      ? '确认清除最近工程记录与本地副本？'
                      : '确认清除自动草稿与备份？'}
                  </span>
                  <button
                    className="btn btn-small"
                    type="button"
                    onClick={() => setPendingClear(null)}
                  >
                    取消
                  </button>
                  <button
                    className="btn btn-small btn-danger"
                    type="button"
                    data-testid="confirm-clear-local-data"
                    onClick={() => void handleConfirmClear()}
                  >
                    确认清除
                  </button>
                </div>
              )}
            </div>
          </section>
        </div>

        <footer className="modal-footer">
          <button className="btn settings-reset-btn" type="button" onClick={restoreDefaults}>
            恢复默认
          </button>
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
