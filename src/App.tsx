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
import { createTutorialPracticeProject } from './examples/tutorial'
import {
  createTutorialLessonProject,
  type TutorialLessonId,
} from './examples/tutorialLessons'
import { decodeProject, ProjectFormatError, type Project } from './schema/project'
import { validateProject } from './schema/validate'
import { useEngineStore } from './store/engineStore'
import { downloadProject, downloadProjectReport, readFileAsText } from './store/persistence'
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
  const fileInputRef = useRef<HTMLInputElement>(null)
  const cleanProjectRef = useRef<Project>(useProjectStore.getState().project)
  const projectDirtyRef = useRef(false)
  const [projectDirty, setProjectDirty] = useState(false)
  const pushNotice = useUiStore((state) => state.pushNotice)
  const pushNoticeLines = useUiStore((state) => state.pushNoticeLines)
  const project = useProjectStore((state) => state.project)
  const runtimeIssue = useEngineStore((state) => state.status.errorIssue)
  const lastRuntimeErrorRef = useRef<string | null>(null)

  const markProjectClean = useCallback(() => {
    cleanProjectRef.current = useProjectStore.getState().project
    projectDirtyRef.current = false
    setProjectDirty(false)
  }, [])

  useEffect(() => {
    const unsubscribe = useProjectStore.subscribe((state, previous) => {
      if (state.project === previous.project) {
        return
      }
      const dirty = state.project !== cleanProjectRef.current
      if (projectDirtyRef.current !== dirty) {
        projectDirtyRef.current = dirty
        setProjectDirty(dirty)
      }
    })
    return unsubscribe
  }, [])

  useEffect(() => {
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      if (!projectDirtyRef.current || !useViewStore.getState().warnBeforeUnload) {
        return
      }
      event.preventDefault()
      event.returnValue = '当前工程有未保存修改，刷新或关闭页面将丢失这些内容。'
      return event.returnValue
    }
    window.addEventListener('beforeunload', handleBeforeUnload)
    return () => window.removeEventListener('beforeunload', handleBeforeUnload)
  }, [])

  const handleSave = useCallback(() => {
    downloadProject(useProjectStore.getState().project)
    markProjectClean()
    pushNotice('工程已导出为 JSON', 'info')
  }, [markProjectClean, pushNotice])

  const handleOpenFileDialog = useCallback(() => {
    fileInputRef.current?.click()
  }, [])

  const handleExportReport = useCallback(() => {
    downloadProjectReport(useProjectStore.getState().project)
    pushNotice('工程报告已导出为 Markdown', 'info')
  }, [pushNotice])

  const performNewProject = useCallback(() => {
    void pauseEngine()
    useProjectStore.getState().newProject()
    const next = useProjectStore.getState().project
    markProjectClean()
    void loadEngineProject(next)
    pushNotice('已新建空白工程', 'info')
  }, [markProjectClean, pushNotice])

  const handleNewProject = useCallback(() => {
    const current = useProjectStore.getState().project
    const hasContent =
      current.blocks.length > 0 || current.connections.length > 0 || current.components.length > 0
    if (hasContent || projectDirtyRef.current) {
      setConfirmNewOpen(true)
    } else {
      performNewProject()
    }
  }, [performNewProject])

  const handleFile = useCallback(
    async (file: File) => {
      try {
        const text = await readFileAsText(file)
        const loaded = hydrateBuiltinProject(decodeProject(text))
        const issues = validateProject(loaded)
        void pauseEngine()
        useProjectStore.getState().loadProject(loaded)
        markProjectClean()
        void loadEngineProject(loaded)
        const suffix = issues.length > 0 ? `，发现 ${issues.length} 个待处理问题` : ''
        pushNotice(
          `已加载工程「${loaded.meta.name}」${suffix}`,
          issues.some((issue) => issue.severity === 'error') ? 'warning' : 'info',
        )
      } catch (error) {
        if (error instanceof ProjectFormatError) {
          pushNoticeLines(error.issues, 'error')
        } else {
          pushNotice(error instanceof Error ? error.message : '加载工程失败', 'error')
        }
      }
    },
    [markProjectClean, pushNotice, pushNoticeLines],
  )

  const handleLoadExample = useCallback(
    (example: Project) => {
      void pauseEngine()
      const loaded = hydrateBuiltinProject(example)
      useProjectStore.getState().loadProject(loaded)
      void loadEngineProject(loaded)
      pushNotice(`已载入示例「${example.meta.name}」`, 'info')
    },
    [pushNotice],
  )

  const handleLoadPractice = useCallback(() => {
    void pauseEngine()
    const loaded = hydrateBuiltinProject(createTutorialPracticeProject())
    useProjectStore.getState().loadProject(loaded)
    void loadEngineProject(loaded)
    const layout = useLayoutStore.getState()
    layout.setLibraryCollapsed(false)
    layout.setInspectorCollapsed(false)
    layout.setScopeCollapsed(false)
    pushNotice('已载入新手练习工程，可以点击开始运行观察波形', 'info')
  }, [pushNotice])

  const handleLoadTutorialLesson = useCallback(
    (lessonId: TutorialLessonId) => {
      void pauseEngine()
      const loaded = hydrateBuiltinProject(createTutorialLessonProject(lessonId))
      useProjectStore.getState().loadProject(loaded)
      void loadEngineProject(loaded)
      const layout = useLayoutStore.getState()
      layout.setLibraryCollapsed(false)
      layout.setInspectorCollapsed(false)
      if (loaded.blocks.some((block) => block.type === 'scope')) {
        layout.setScopeCollapsed(false)
      }
    },
    [],
  )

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
  }, [debugSingleStep, handleOpenFileDialog, handleSave, resetSimulation, singleStep, toggleRun])

  return (
    <div className="app">
      <Toolbar
        dirty={projectDirty}
        onSave={handleSave}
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
          handleLoadExample(example)
        }}
      />
      <AboutDialog open={aboutOpen} onClose={() => setAboutOpen(false)} />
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
