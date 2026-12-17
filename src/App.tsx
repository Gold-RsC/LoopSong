import { useCallback, useEffect, useRef, useState } from 'react'
import AboutDialog from './editor/AboutDialog'
import ConfirmDialog from './editor/ConfirmDialog'
import AppFooter from './editor/AppFooter'
import ComponentEditor from './editor/ComponentEditor'
import DiagnosticsDialog from './editor/DiagnosticsDialog'
import ExampleLibraryDialog from './editor/ExampleLibraryDialog'
import NoticeBar from './editor/NoticeBar'
import ProjectSettingsDialog from './editor/ProjectSettingsDialog'
import SystemSettingsDialog from './editor/SystemSettingsDialog'
import TutorialOverlay from './editor/TutorialOverlay'
import UnsavedChangesDialog from './editor/UnsavedChangesDialog'
import Workspace from './editor/Workspace'
import Toolbar from './editor/Toolbar'
import {
  debugStepEngine,
  loadEngineProject,
  pauseEngine,
  resetEngine,
  startEngine,
  stepEngine,
  syncEngineProject,
} from './engine/client'
import { hydrateBuiltinProject } from './components/hydrate'
import {
  FilePickerCanceledError,
  pickOpenProjectFile,
  supportsFileSystemAccess,
  type FileSystemFileHandleLike,
} from './lib/fileSystem'
import { createTutorialPracticeProject } from './examples/tutorial'
import { createTutorialLessonProject, type TutorialLessonId } from './examples/tutorialLessons'
import { decodeProject, ProjectFormatError, type Project } from './schema/project'
import { validateProject } from './schema/validate'
import { useEngineStore } from './store/engineStore'
import { assertValidProjectFile, downloadProjectReport, readFileAsText } from './store/persistence'
import { initializeFileStore, useFileStore } from './store/fileStore'
import { useLayoutStore } from './store/layoutStore'
import { useProjectStore } from './store/projectStore'
import { useTutorialStore } from './store/tutorialStore'
import { useUiStore } from './store/uiStore'
import { useViewStore } from './store/viewStore'
import ScopePanel from './scope/ScopePanel'

export default function App() {
  const [aboutOpen, setAboutOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [systemSettingsOpen, setSystemSettingsOpen] = useState(false)
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false)
  const [examplesOpen, setExamplesOpen] = useState(false)
  const [confirmNewOpen, setConfirmNewOpen] = useState(false)
  const [guardRequest, setGuardRequest] = useState<{
    message?: string
    resolve: (proceed: boolean) => void
  } | null>(null)
  const [guardBusy, setGuardBusy] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const pushNotice = useUiStore((state) => state.pushNotice)
  const pushNoticeLines = useUiStore((state) => state.pushNoticeLines)
  const project = useProjectStore((state) => state.project)
  const saveStatus = useFileStore((state) => state.saveStatus)
  const dirty = saveStatus !== 'clean'
  const runtimeIssue = useEngineStore((state) => state.status.errorIssue)
  const lastRuntimeErrorRef = useRef<string | null>(null)

  useEffect(() => initializeFileStore(), [])

  useEffect(() => {
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      if (
        useFileStore.getState().saveStatus === 'clean' ||
        !useViewStore.getState().warnBeforeUnload
      ) {
        return
      }
      event.preventDefault()
      event.returnValue = '当前工程有未保存修改，刷新或关闭页面将丢失这些内容。'
      return event.returnValue
    }
    window.addEventListener('beforeunload', handleBeforeUnload)
    return () => window.removeEventListener('beforeunload', handleBeforeUnload)
  }, [])

  useEffect(() => {
    const name = project.meta.name || '未命名工程'
    document.title = `${dirty ? '● ' : ''}${name} — LoopSong`
  }, [dirty, project.meta.name])

  const saveCurrentProject = useCallback(
    async (forceDialog = false): Promise<boolean> => {
      const outcome = forceDialog
        ? await useFileStore.getState().saveProjectAs()
        : await useFileStore.getState().saveProject()
      if (outcome.ok) {
        if (outcome.method === 'handle') {
          pushNotice(
            forceDialog ? `已另存为「${outcome.fileName}」` : `已保存到「${outcome.fileName}」`,
            'info',
          )
        } else {
          pushNotice(
            `已下载工程副本「${outcome.fileName}」（当前浏览器不支持直接覆盖本地文件）`,
            'info',
          )
        }
        return true
      }
      if (outcome.canceled) {
        return false
      }
      pushNotice(outcome.error ?? '保存工程失败', 'error')
      return false
    },
    [pushNotice],
  )

  const handleSave = useCallback(() => {
    void saveCurrentProject(false)
  }, [saveCurrentProject])

  const handleSaveAs = useCallback(() => {
    void saveCurrentProject(true)
  }, [saveCurrentProject])

  const guardUnsaved = useCallback((message?: string): Promise<boolean> => {
    if (useFileStore.getState().saveStatus === 'clean') {
      return Promise.resolve(true)
    }
    return new Promise<boolean>((resolve) => {
      setGuardRequest({ message, resolve })
    })
  }, [])

  const settleGuard = useCallback((proceed: boolean) => {
    setGuardRequest((current) => {
      current?.resolve(proceed)
      return null
    })
  }, [])

  const handleGuardSave = useCallback(async () => {
    setGuardBusy(true)
    try {
      const saved = await saveCurrentProject(false)
      if (saved) {
        settleGuard(true)
      }
    } finally {
      setGuardBusy(false)
    }
  }, [saveCurrentProject, settleGuard])

  const openProjectFromFile = useCallback(
    async (file: File, handle: FileSystemFileHandleLike | null) => {
      let decoded: Project
      try {
        assertValidProjectFile(file)
        const text = await readFileAsText(file)
        decoded = hydrateBuiltinProject(decodeProject(text))
      } catch (error) {
        if (error instanceof ProjectFormatError) {
          pushNoticeLines(error.issues, 'error')
        } else {
          pushNotice(error instanceof Error ? error.message : '加载工程失败', 'error')
        }
        return
      }
      const issues = validateProject(decoded)
      const proceed = await guardUnsaved('当前工程有未保存修改。打开新工程前是否先保存？')
      if (!proceed) {
        return
      }
      void pauseEngine()
      const loaded = useFileStore.getState().loadProjectAs(decoded, {
        source: 'file',
        fileName: file.name,
        handle,
        clean: true,
        lastSavedAt: file.lastModified ? new Date(file.lastModified).toISOString() : null,
        lastKnownMtime: handle ? file.lastModified : null,
      })
      void loadEngineProject(loaded)
      const suffix = issues.length > 0 ? `，发现 ${issues.length} 个待处理问题` : ''
      pushNotice(
        `已加载工程「${loaded.meta.name}」${suffix}`,
        issues.some((issue) => issue.severity === 'error') ? 'warning' : 'info',
      )
    },
    [guardUnsaved, pushNotice, pushNoticeLines],
  )

  const handleOpenFileDialog = useCallback(async () => {
    if (supportsFileSystemAccess()) {
      try {
        const picked = await pickOpenProjectFile()
        if (picked) {
          await openProjectFromFile(picked.file, picked.handle)
          return
        }
      } catch (error) {
        if (error instanceof FilePickerCanceledError) {
          return
        }
        // 浏览器拒绝原生选择器时降级到隐藏 input
      }
    }
    fileInputRef.current?.click()
  }, [openProjectFromFile])

  const handleFile = useCallback(
    (file: File) => {
      void openProjectFromFile(file, null)
    },
    [openProjectFromFile],
  )

  const handleExportReport = useCallback(() => {
    downloadProjectReport(useProjectStore.getState().project)
    pushNotice('工程报告已导出为 Markdown', 'info')
  }, [pushNotice])

  const performNewProject = useCallback(() => {
    void pauseEngine()
    const next = useFileStore.getState().startNewProject()
    void loadEngineProject(next)
    pushNotice('已新建空白工程', 'info')
  }, [pushNotice])

  const handleNewProject = useCallback(async () => {
    const current = useProjectStore.getState().project
    const hasContent =
      current.blocks.length > 0 || current.connections.length > 0 || current.components.length > 0
    if (useFileStore.getState().saveStatus !== 'clean') {
      const proceed = await guardUnsaved('新建工程会清空当前工程中的未保存修改。是否先保存？')
      if (!proceed) {
        return
      }
      performNewProject()
      return
    }
    if (hasContent) {
      setConfirmNewOpen(true)
    } else {
      performNewProject()
    }
  }, [guardUnsaved, performNewProject])

  const handleLoadExample = useCallback(
    async (example: Project) => {
      const proceed = await guardUnsaved('当前工程有未保存修改。载入示例前是否先保存？')
      if (!proceed) {
        return
      }
      void pauseEngine()
      const hydrated = hydrateBuiltinProject(example)
      const loaded = useFileStore.getState().loadProjectAs(hydrated, {
        source: 'example',
        clean: true,
      })
      void loadEngineProject(loaded)
      pushNotice(`已载入示例「${example.meta.name}」`, 'info')
    },
    [guardUnsaved, pushNotice],
  )

  const handleLoadPractice = useCallback(async () => {
    const proceed = await guardUnsaved('当前工程有未保存修改。载入练习工程前是否先保存？')
    if (!proceed) {
      return
    }
    void pauseEngine()
    const tutorialOpen = useTutorialStore.getState().open
    const loaded = useFileStore
      .getState()
      .loadProjectAs(hydrateBuiltinProject(createTutorialPracticeProject()), {
        source: tutorialOpen ? 'tutorial' : 'example',
        clean: true,
      })
    void loadEngineProject(loaded)
    const layout = useLayoutStore.getState()
    layout.setLibraryCollapsed(false)
    layout.setInspectorCollapsed(false)
    layout.setScopeCollapsed(false)
    pushNotice('已载入新手练习工程，可以点击开始运行观察波形', 'info')
  }, [guardUnsaved, pushNotice])

  const handleLoadTutorialLesson = useCallback((lessonId: TutorialLessonId) => {
    void pauseEngine()
    const loaded = useFileStore
      .getState()
      .loadProjectAs(hydrateBuiltinProject(createTutorialLessonProject(lessonId)), {
        source: 'tutorial',
        clean: true,
      })
    void loadEngineProject(loaded)
    const layout = useLayoutStore.getState()
    layout.setLibraryCollapsed(false)
    layout.setInspectorCollapsed(false)
    if (loaded.blocks.some((block) => block.type === 'scope')) {
      layout.setScopeCollapsed(false)
    }
  }, [])

  const ensureEngine = useCallback(async (): Promise<boolean> => {
    const current = useProjectStore.getState().project
    const result = await syncEngineProject(current)
    if (!result.ok) {
      pushNotice(
        result.issues.find((issue) => issue.severity === 'error')?.message ?? '工程编译失败',
        'error',
      )
      return false
    }
    return true
  }, [pushNotice])

  const toggleRun = useCallback(async () => {
    const status = useEngineStore.getState().status
    if (status.running) {
      await pauseEngine()
      return
    }
    if (!(await ensureEngine())) {
      return
    }
    const result = await startEngine()
    if (!result.ok) {
      pushNotice(result.error ?? '启动仿真失败', 'error')
    }
  }, [ensureEngine, pushNotice])

  const singleStep = useCallback(async () => {
    if (useEngineStore.getState().status.running) {
      return
    }
    if (await ensureEngine()) {
      await stepEngine(1)
    }
  }, [ensureEngine])

  const debugSingleStep = useCallback(async () => {
    if (useEngineStore.getState().status.running) {
      return
    }
    if (await ensureEngine()) {
      await debugStepEngine()
    }
  }, [ensureEngine])

  const resetSimulation = useCallback(async () => {
    if (await ensureEngine()) {
      await resetEngine()
    }
  }, [ensureEngine])

  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (useEngineStore.getState().status.running) {
        return
      }
      void syncEngineProject(project)
    }, 150)
    return () => window.clearTimeout(timer)
  }, [project])

  useEffect(() => {
    if (!runtimeIssue) {
      lastRuntimeErrorRef.current = null
      return
    }
    const key = `${runtimeIssue.blockId ?? ''}|${runtimeIssue.message}`
    if (lastRuntimeErrorRef.current === key) {
      return
    }
    lastRuntimeErrorRef.current = key
    pushNotice(runtimeIssue.message, 'error')
  }, [pushNotice, runtimeIssue])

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

      // 普通弹窗把按键交给自身；组件编辑器需要保留画布快捷键
      const dialog = target?.closest('[role="dialog"]')
      if (dialog && !dialog.hasAttribute('data-component-editor')) {
        return
      }

      const modifier = event.ctrlKey || event.metaKey
      const key = event.key.toLowerCase()
      const store = useProjectStore.getState()
      const running = useEngineStore.getState().status.running
      if (store.editStack.length > 0 && !modifier && (key === ' ' || key === 's' || key === 'r')) {
        return
      }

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
      } else if (modifier && event.shiftKey && key === 's') {
        event.preventDefault()
        handleSaveAs()
      } else if (modifier && key === 's') {
        event.preventDefault()
        handleSave()
      } else if (modifier && key === 'o') {
        event.preventDefault()
        handleOpenFileDialog()
      } else if (modifier && key === 'd') {
        event.preventDefault()
        if (!running && store.selectedBlockIds.length > 0) {
          store.duplicateBlocks(store.selectedBlockIds)
        }
      } else if (modifier && key === 'a') {
        event.preventDefault()
        store.selectAllBlocks()
      } else if (modifier && event.shiftKey && key === 'l') {
        event.preventDefault()
        if (!running) {
          store.autoLayout()
        }
      } else if (!modifier && event.key === ' ') {
        event.preventDefault()
        void toggleRun()
      } else if (!modifier && event.shiftKey && key === 's') {
        event.preventDefault()
        void debugSingleStep()
      } else if (!modifier && !event.shiftKey && (key === 's' || key === 'r')) {
        event.preventDefault()
        if (key === 's') {
          void singleStep()
        } else {
          void resetSimulation()
        }
      } else if (event.key === 'Delete' || event.key === 'Backspace') {
        if (!running) {
          if (store.selectedConnectionId) {
            event.preventDefault()
            store.removeConnections([store.selectedConnectionId])
          } else if (store.selectedBlockIds.length > 0) {
            event.preventDefault()
            store.removeBlocks(store.selectedBlockIds)
          }
        }
      } else if (event.key === 'Escape') {
        if (useTutorialStore.getState().open) {
          event.preventDefault()
          useTutorialStore.getState().closeTutorial()
          return
        }
        if (store.editStack.length > 0) {
          event.preventDefault()
          store.exitComponent()
        }
        store.cancelConnection()
        store.selectBlocks([])
        store.selectConnection(null)
        setAboutOpen(false)
        setSettingsOpen(false)
        setSystemSettingsOpen(false)
        setDiagnosticsOpen(false)
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [
    debugSingleStep,
    handleOpenFileDialog,
    handleSave,
    handleSaveAs,
    resetSimulation,
    singleStep,
    toggleRun,
  ])

  return (
    <div className="app">
      <Toolbar
        dirty={dirty}
        saveStatus={saveStatus}
        onSave={handleSave}
        onSaveAs={handleSaveAs}
        onLoad={handleOpenFileDialog}
        onNew={handleNewProject}
        onExportReport={handleExportReport}
        onOpenSettings={() => setSettingsOpen(true)}
        onOpenSystemSettings={() => setSystemSettingsOpen(true)}
        onOpenDiagnostics={() => setDiagnosticsOpen(true)}
        onOpenExamples={() => setExamplesOpen(true)}
      />
      <NoticeBar />

      <input
        ref={fileInputRef}
        data-testid="project-file-input"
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

      <Workspace />

      <ScopePanel />

      <AppFooter onOpenAbout={() => setAboutOpen(true)} />

      <ProjectSettingsDialog open={settingsOpen} onClose={() => setSettingsOpen(false)} />
      <SystemSettingsDialog
        open={systemSettingsOpen}
        onClose={() => setSystemSettingsOpen(false)}
      />
      <DiagnosticsDialog open={diagnosticsOpen} onClose={() => setDiagnosticsOpen(false)} />
      <ExampleLibraryDialog
        open={examplesOpen}
        onClose={() => setExamplesOpen(false)}
        onLoad={(example) => {
          setExamplesOpen(false)
          void handleLoadExample(example)
        }}
      />
      <AboutDialog open={aboutOpen} onClose={() => setAboutOpen(false)} />
      {guardRequest && (
        <UnsavedChangesDialog
          message={guardRequest.message}
          busy={guardBusy}
          onSave={() => void handleGuardSave()}
          onDiscard={() => settleGuard(true)}
          onCancel={() => settleGuard(false)}
        />
      )}
      {confirmNewOpen && (
        <ConfirmDialog
          title="新建工程"
          message="当前工程内容将被清空，且未保存的修改会丢失。确定要新建空白工程吗？"
          confirmLabel="新建空白工程"
          danger
          onCancel={() => setConfirmNewOpen(false)}
          onConfirm={() => {
            setConfirmNewOpen(false)
            performNewProject()
          }}
        />
      )}
      <ComponentEditor />
      <TutorialOverlay
        onLoadPractice={handleLoadPractice}
        onLoadLesson={handleLoadTutorialLesson}
      />
    </div>
  )
}
