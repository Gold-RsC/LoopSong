import { useCallback, useEffect, useRef, useState } from 'react'
import AboutDialog from './editor/AboutDialog'
import Canvas from './editor/Canvas'
import Inspector from './editor/Inspector'
import NoticeBar from './editor/NoticeBar'
import Palette from './editor/Palette'
import ProjectSettingsDialog from './editor/ProjectSettingsDialog'
import Toolbar from './editor/Toolbar'
import { createVcmExample } from './examples/vcmProject'
import { decodeProject, ProjectFormatError } from './schema/project'
import { validateProject } from './schema/validate'
import { useEngineStore } from './store/engineStore'
import { downloadProject, readFileAsText } from './store/persistence'
import { useProjectStore } from './store/projectStore'
import { useUiStore } from './store/uiStore'
import ScopePanel from './scope/ScopePanel'

export default function App() {
  const [aboutOpen, setAboutOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const pushNotice = useUiStore((state) => state.pushNotice)
  const pushNoticeLines = useUiStore((state) => state.pushNoticeLines)

  const handleSave = useCallback(() => {
    downloadProject(useProjectStore.getState().project)
    pushNotice('工程已导出为 JSON', 'info')
  }, [pushNotice])

  const handleOpenFileDialog = useCallback(() => {
    fileInputRef.current?.click()
  }, [])

  const handleFile = useCallback(
    async (file: File) => {
      try {
        const text = await readFileAsText(file)
        const project = decodeProject(text)
        useProjectStore.getState().loadProject(project)
        const issues = validateProject(project)
        if (issues.length > 0) {
          pushNoticeLines(
            issues.map((issue) => issue.message),
            issues.some((issue) => issue.severity === 'error') ? 'warning' : 'info',
          )
        }
        pushNotice(`已加载工程「${project.meta.name}」`, 'info')
      } catch (error) {
        if (error instanceof ProjectFormatError) {
          pushNoticeLines(error.issues, 'error')
        } else {
          pushNotice(error instanceof Error ? error.message : '加载工程失败', 'error')
        }
      }
    },
    [pushNotice, pushNoticeLines],
  )

  const handleLoadExample = useCallback(() => {
    useProjectStore.getState().loadProject(createVcmExample())
    pushNotice('已载入「逆变器 VCM 闭环」示例', 'info')
  }, [pushNotice])

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return
      }

      const modifier = event.ctrlKey || event.metaKey
      const key = event.key.toLowerCase()
      const store = useProjectStore.getState()
      const running = useEngineStore.getState().status.running

      if (modifier && key === 'z') {
        event.preventDefault()
        if (running) {
          return
        }
        if (event.shiftKey) {
          store.redo()
        } else {
          store.undo()
        }
      } else if (modifier && key === 'y') {
        event.preventDefault()
        if (!running) {
          store.redo()
        }
      } else if (modifier && key === 's') {
        event.preventDefault()
        handleSave()
      } else if (modifier && key === 'o') {
        event.preventDefault()
        handleOpenFileDialog()
      } else if (modifier && key === 'd') {
        event.preventDefault()
        if (!running && store.selectedBlockId) {
          store.duplicateBlock(store.selectedBlockId)
        }
      } else if (event.key === 'Delete') {
        if (!running && store.selectedBlockId) {
          event.preventDefault()
          store.removeBlocks([store.selectedBlockId])
        }
      } else if (event.key === 'Escape') {
        store.selectBlock(null)
        setAboutOpen(false)
        setSettingsOpen(false)
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [handleOpenFileDialog, handleSave])

  return (
    <div className="app">
      <Toolbar
        onSave={handleSave}
        onLoad={handleOpenFileDialog}
        onLoadExample={handleLoadExample}
        onOpenSettings={() => setSettingsOpen(true)}
        onOpenAbout={() => setAboutOpen(true)}
      />
      <NoticeBar />

      <input
        ref={fileInputRef}
        type="file"
        accept=".json,application/json"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0]
          event.target.value = ''
          if (file) {
            void handleFile(file)
          }
        }}
      />

      <main className="workspace">
        <Palette />
        <Canvas />
        <Inspector />
      </main>

      <ScopePanel />

      <ProjectSettingsDialog open={settingsOpen} onClose={() => setSettingsOpen(false)} />
      <AboutDialog open={aboutOpen} onClose={() => setAboutOpen(false)} />
    </div>
  )
}
