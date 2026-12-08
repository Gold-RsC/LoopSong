import { useUiStore } from '../store/uiStore'

export default function NoticeBar() {
  const notices = useUiStore((state) => state.notices)
  const dismissNotice = useUiStore((state) => state.dismissNotice)

  if (notices.length === 0) {
    return null
  }

  return (
    <div className="notice-bar" role="status" aria-live="polite">
      {notices.map((notice) => (
        <div className={`notice notice-${notice.level}`} key={notice.id}>
          <span className="notice-message">{notice.message}</span>
          <button
            className="notice-close"
            type="button"
            aria-label="关闭提示"
            onClick={() => dismissNotice(notice.id)}
          >
            ✕
          </button>
        </div>
      ))}
    </div>
  )
}
