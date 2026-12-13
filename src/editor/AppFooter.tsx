interface AppFooterProps {
  onOpenAbout: () => void
}

const REPOSITORY_URL = 'https://github.com/Gold-RsC/LoopSong'
const AUTHOR_URL = 'https://github.com/Gold-RsC'

export default function AppFooter({ onOpenAbout }: AppFooterProps) {
  return (
    <footer className="app-footer">
      <span className="app-footer-brand">
        LoopSong <span className="app-footer-version">v{__APP_VERSION__}</span>
      </span>
      <span className="app-footer-sep" aria-hidden="true" />
      <a href={REPOSITORY_URL} target="_blank" rel="noreferrer">
        GitHub：github.com/Gold-RsC/LoopSong
      </a>
      <span className="app-footer-sep" aria-hidden="true" />
      <a href={AUTHOR_URL} target="_blank" rel="noreferrer">
        作者：Gold_RsC
      </a>
      <span className="app-footer-spacer" aria-hidden="true" />
      <button className="app-footer-about" type="button" onClick={onOpenAbout}>
        关于 / 开源致谢
      </button>
    </footer>
  )
}
