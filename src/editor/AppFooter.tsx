import { useTutorialStore } from '../store/tutorialStore'

interface AppFooterProps {
  onOpenAbout: () => void
}

const REPOSITORY_URL = 'https://github.com/Gold-RsC/LoopSong'
const CONTACT_EMAIL = 'Gold_RsC@163.com'

function GitHubIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
    </svg>
  )
}

function MailIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
      <rect x="2" y="3.5" width="12" height="9" rx="1.5" />
      <path d="m2.8 4.5 5.2 4 5.2-4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function InfoIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
      <circle cx="8" cy="8" r="6" />
      <path d="M8 7.2V11M8 4.8h.01" strokeLinecap="round" />
    </svg>
  )
}

function TutorialIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
      <circle cx="8" cy="8" r="6" />
      <path d="M6.4 6.2a1.7 1.7 0 1 1 2.6 1.3c-.7.5-1 .9-1 1.6M8 11.2h.01" strokeLinecap="round" />
    </svg>
  )
}

export default function AppFooter({ onOpenAbout }: AppFooterProps) {
  const openTutorial = useTutorialStore((state) => state.openTutorial)
  return (
    <footer className="app-footer">
      <a
        className="app-footer-link"
        href={REPOSITORY_URL}
        target="_blank"
        rel="noreferrer"
        aria-label="GitHub 项目：github.com/Gold-RsC/LoopSong"
      >
        <GitHubIcon />
        <span>github.com/Gold-RsC/LoopSong</span>
      </a>

      <span className="app-footer-divider" aria-hidden="true" />

      <a
        className="app-footer-link"
        href={`mailto:${CONTACT_EMAIL}`}
        title="联系作者"
        aria-label={`联系作者：${CONTACT_EMAIL}`}
      >
        <MailIcon />
        <span>{CONTACT_EMAIL}</span>
      </a>

      <span className="app-footer-spacer" aria-hidden="true" />

      <button
        className="app-footer-about app-footer-tutorial"
        type="button"
        onClick={openTutorial}
        title="打开新手教程"
      >
        <TutorialIcon />
        新手教程
      </button>

      <button className="app-footer-about" type="button" onClick={onOpenAbout}>
        <InfoIcon />
        关于 / 开源致谢
      </button>
    </footer>
  )
}
