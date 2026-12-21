import { useCallback, useEffect, useRef, useState, type DragEvent } from 'react'
import AboutDialog from './editor/AboutDialog'
import ConfirmDialog from './editor/ConfirmDialog'
import AppFooter from './editor/AppFooter'
import ComponentEditor from './editor/ComponentEditor'
import DiagnosticsDialog from './editor/DiagnosticsDialog'
import DraftRecoveryDialog from './editor/DraftRecoveryDialog'
import ExampleLibraryDialog from './editor/ExampleLibraryDialog'
import ExportLibraryDialog from './editor/ExportLibraryDialog'
import FileConflictDialog from './editor/FileConflictDialog'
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
  queryReadPermission,
  requestReadPermission,
  supportsFileSystemAccess,
  type FileSystemFileHandleLike,
} from './lib/fileSystem'
import { createTutorialPracticeProject } from './examples/tutorial'
import { createTutorialLessonProject, type TutorialLessonId } from './examples/tutorialLessons'
import { decodeProject, isFlatModeEnabled, ProjectFormatError, type Project } from './schema/project'
import { validateProject } from './schema/validate'
import { useEngineStore } from './store/engineStore'
import { assertValidProjectFile, readFileAsText, saveProjectReport } from './store/persistence'
import {
  initializeFileStore,
  useFileStore,
  type ConflictDecision,
  type FileConflictInfo,
  type RestoreDraftResult,
} from './store/fileStore'
import { getHandleRecord, getRecentRecord } from './store/fileStorage'
import { useLayoutStore } from './store/layoutStore'
import { useProjectStore } from './store/projectStore'
import { useTutorialStore } from './store/tutorialStore'
import { useUiStore } from './store/uiStore'
import { useViewStore } from './store/viewStore'
import ScopePanel from './scope/ScopePanel'

function formatDraftTime(timestamp: number): string {
  return new Date(timestamp).toLocaleString([], {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export default function App() {
  const [aboutOpen, setAboutOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [systemSettingsOpen, setSystemSettingsOpenState] = useState(false)
  const setProjectSettingsOpen = useUiStore((state) => state.setProjectSettingsOpen)
  const setProjectSettingsOrderPolicyDraft = useUiStore(
    (state) => state.setProjectSettingsOrderPolicyDraft,
  )
  const setProjectSettingsFlatModeDraft = useUiStore(
    (state) => state.setProjectSettingsFlatModeDraft,
  )
  const setSystemSettingsOpen = useUiStore((state) => state.setSystemSettingsOpen)
  useEffect(() => {
    setProjectSettingsOpen(settingsOpen)
    if (!settingsOpen) {
      setProjectSettingsOrderPolicyDraft(null)
      setProjectSettingsFlatModeDraft(null)
    }
  }, [
    setProjectSettingsFlatModeDraft,
    setProjectSettingsOpen,
    setProjectSettingsOrderPolicyDraft,
    settingsOpen,
  ])
  useEffect(() => {
    setSystemSettingsOpen(systemSettingsOpen)
  }, [setSystemSettingsOpen, systemSettingsOpen])
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false)
  const [examplesOpen, setExamplesOpen] = useState(false)
  const [exportLibraryOpen, setExportLibraryOpen] = useState(false)
  const [confirmNewOpen, setConfirmNewOpen] = useState(false)
  const [confirmClearRecentOpen, setConfirmClearRecentOpen] = useState(false)
  const [draftDialogOpen, setDraftDialogOpen] = useState(false)
  const [fileDragActive, setFileDragActive] = useState(false)
  const [guardRequest, setGuardRequest] = useState<{
    message?: string
    resolve: (proceed: boolean) => void
  } | null>(null)
  const [guardBusy, setGuardBusy] = useState(false)
  const [conflictRequest, setConflictRequest] = useState<{
    info: FileConflictInfo
    resolve: (decision: ConflictDecision) => void
  } | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const dragDepthRef = useRef(0)
  const pushNotice = useUiStore((state) => state.pushNotice)
  const pushNoticeLines = useUiStore((state) => state.pushNoticeLines)
  const project = useProjectStore((state) => state.project)
  const saveStatus = useFileStore((state) => state.saveStatus)
  const hasRecoveryDraft = useFileStore((state) => state.hasRecoveryDraft)
  const activeDraft = useFileStore((state) => state.activeDraft)
  const backups = useFileStore((state) => state.backups)
  const recentProjects = useFileStore((state) => state.recent)
  const dirty = saveStatus !== 'clean'
  const runtimeIssue = useEngineStore((state) => state.status.errorIssue)
  const lastRuntimeErrorRef = useRef<string | null>(null)

  useEffect(() => initializeFileStore(), [])

  useEffect(() => {
    let wasOpen = useTutorialStore.getState().open
    return useTutorialStore.subscribe((state) => {
      if (state.open === wasOpen) {
        return
      }
      wasOpen = state.open
      if (state.open) {
        useFileStore.getState().beginTutorialSession()
        if (useFileStore.getState().saveStatus !== 'clean') {
          pushNotice('已暂存当前工程，关闭教程后将恢复', 'info')
        }
      } else {
        const restored = useFileStore.getState().restoreTutorialReturn()
        if (restored) {
          void pauseEngine()
          void loadEngineProject(restored)
          pushNotice('已恢复教程前的工程', 'info')
        }
      }
    })
  }, [pushNotice])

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

  const resolveFileConflict = useCallback(
    (info: FileConflictInfo): Promise<ConflictDecision> =>
      new Promise<ConflictDecision>((resolve) => {
        setConflictRequest({ info, resolve })
      }),
    [],
  )

  const settleConflict = useCallback((decision: ConflictDecision) => {
    setConflictRequest((current) => {
      current?.resolve(decision)
      return null
    })
  }, [])

  const saveCurrentProject = useCallback(
    async (forceDialog = false): Promise<boolean> => {
      const outcome = await useFileStore.getState().saveProject({
        forceDialog,
        resolveConflict: resolveFileConflict,
      })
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
    [pushNotice, resolveFileConflict],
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

  const handleExportReport = useCallback(async () => {
    const result = await saveProjectReport(useProjectStore.getState().project)
    if (result.ok) {
      pushNotice(
        result.method === 'handle'
          ? `已保存工程报告到「${result.fileName}」`
          : '已下载工程报告（Markdown）',
        'info',
      )
    } else if (!result.canceled) {
      pushNotice(result.error ?? '导出工程报告失败', 'error')
    }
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
    const tutorialOpen = useTutorialStore.getState().open
    if (!tutorialOpen) {
      const proceed = await guardUnsaved('当前工程有未保存修改。载入练习工程前是否先保存？')
      if (!proceed) {
        return
      }
    }
    void pauseEngine()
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

  const applyRestoredDraft = useCallback(
    async (result: RestoreDraftResult | null, label: string) => {
      if (!result) {
        pushNotice(useFileStore.getState().draftError ?? '没有可恢复的草稿', 'warning')
        return
      }
      await pauseEngine()
      void loadEngineProject(result.project)
      const errorCount = result.issues.filter((issue) => issue.severity === 'error').length
      pushNotice(
        errorCount > 0
          ? `已恢复${label}「${result.name}」，发现 ${errorCount} 个待处理问题`
          : `已恢复${label}「${result.name}」`,
        errorCount > 0 ? 'warning' : 'info',
      )
    },
    [pushNotice],
  )

  const handleRestoreActiveDraft = useCallback(
    async (fromDialog = false) => {
      const proceed = await guardUnsaved('恢复草稿会替换当前工程。是否先保存当前工程？')
      if (!proceed) {
        return
      }
      const result = await useFileStore.getState().restoreActiveDraft()
      await applyRestoredDraft(result, '工程草稿')
      if (fromDialog) {
        setDraftDialogOpen(false)
      }
    },
    [applyRestoredDraft, guardUnsaved],
  )

  const handleRestoreBackupDraft = useCallback(
    async (id: string) => {
      const proceed = await guardUnsaved('恢复自动备份会替换当前工程。是否先保存当前工程？')
      if (!proceed) {
        return
      }
      const result = await useFileStore.getState().restoreBackupDraft(id)
      await applyRestoredDraft(result, '自动备份')
      setDraftDialogOpen(false)
    },
    [applyRestoredDraft, guardUnsaved],
  )

  const handleDiscardActiveDraft = useCallback(async () => {
    await useFileStore.getState().discardActiveDraft()
    pushNotice('已丢弃自动草稿', 'info')
  }, [pushNotice])

  const handleOpenRecent = useCallback(
    async (id: string) => {
      const proceed = await guardUnsaved('当前工程有未保存修改。打开最近工程前是否先保存？')
      if (!proceed) {
        return
      }
      const record = await getRecentRecord(id)
      if (!record) {
        pushNotice('最近工程记录不存在或已被清除', 'warning')
        return
      }
      let text = record.snapshotJson
      let handle: FileSystemFileHandleLike | null = null
      let fromDisk = false
      let lastKnownMtime: number | null = null
      let fileName = record.fileName
      if (record.hasHandle) {
        const storedHandle = await getHandleRecord(id)
        if (storedHandle) {
          let permission = await queryReadPermission(storedHandle)
          if (permission !== 'granted') {
            permission = await requestReadPermission(storedHandle)
          }
          if (permission === 'granted') {
            try {
              const file = await storedHandle.getFile()
              assertValidProjectFile(file)
              text = await readFileAsText(file)
              handle = storedHandle
              fromDisk = true
              lastKnownMtime = file.lastModified
              fileName = storedHandle.name
            } catch (error) {
              pushNotice(
                error instanceof Error
                  ? `读取原文件失败，已载入本地副本：${error.message}`
                  : '读取原文件失败，已载入本地副本',
                'warning',
              )
            }
          } else {
            pushNotice('没有读取原文件的权限，已载入本地副本', 'warning')
          }
        }
      }
      let decoded: Project
      try {
        decoded = hydrateBuiltinProject(decodeProject(text))
      } catch (error) {
        if (error instanceof ProjectFormatError) {
          pushNoticeLines(error.issues, 'error')
        } else {
          pushNotice(error instanceof Error ? error.message : '打开最近工程失败', 'error')
        }
        return
      }
      const issues = validateProject(decoded)
      void pauseEngine()
      const loaded = useFileStore.getState().loadProjectAs(decoded, {
        source: fromDisk ? 'file' : 'recent',
        fileName,
        handle,
        clean: true,
        recentId: record.id,
        lastSavedAt:
          fromDisk && lastKnownMtime
            ? new Date(lastKnownMtime).toISOString()
            : record.updatedAt || null,
        lastKnownMtime,
      })
      void loadEngineProject(loaded)
      const suffix =
        issues.filter((issue) => issue.severity === 'error').length > 0
          ? `，发现 ${issues.length} 个待处理问题`
          : ''
      pushNotice(
        fromDisk
          ? `已打开最近工程「${loaded.meta.name}」${suffix}`
          : `已从本地副本打开「${loaded.meta.name}」（磁盘文件可能已有更新）${suffix}`,
        fromDisk && issues.length === 0 ? 'info' : 'warning',
      )
    },
    [guardUnsaved, pushNotice, pushNoticeLines],
  )

  const handleClearRecentProjects = useCallback(async () => {
    await useFileStore.getState().clearRecentProjects()
    pushNotice('已清除最近工程记录', 'info')
  }, [pushNotice])

  const isFileDrag = (event: DragEvent<HTMLDivElement>): boolean =>
    Array.from(event.dataTransfer.types ?? []).includes('Files')

  const handleAppDragEnter = (event: DragEvent<HTMLDivElement>) => {
    if (!isFileDrag(event)) {
      return
    }
    event.preventDefault()
    dragDepthRef.current += 1
    setFileDragActive(true)
  }

  const handleAppDragOver = (event: DragEvent<HTMLDivElement>) => {
    if (!isFileDrag(event)) {
      return
    }
    event.preventDefault()
    event.dataTransfer.dropEffect = 'copy'
    if (!fileDragActive) {
      setFileDragActive(true)
    }
  }

  const handleAppDragLeave = (event: DragEvent<HTMLDivElement>) => {
    if (!isFileDrag(event)) {
      return
    }
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1)
    if (dragDepthRef.current === 0) {
      setFileDragActive(false)
    }
  }

  const handleAppDrop = (event: DragEvent<HTMLDivElement>) => {
    if (!isFileDrag(event)) {
      return
    }
    event.preventDefault()
    event.stopPropagation()
    dragDepthRef.current = 0
    setFileDragActive(false)
    const files = Array.from(event.dataTransfer.files ?? [])
    if (files.length === 0) {
      return
    }
    if (files.length > 1) {
      pushNotice('一次只能打开一个工程文件', 'warning')
      return
    }
    const file = files[0]
    if (file) {
      void openProjectFromFile(file, null)
    }
  }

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
          if (isFlatModeEnabled(store.project)) {
            store.autoLayoutAll()
          } else {
            store.autoLayout()
          }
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
          if (store.selectedOrderEdgeId) {
            event.preventDefault()
            store.removeOrderEdges([store.selectedOrderEdgeId])
          } else if (store.selectedConnectionId) {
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
        store.selectOrderEdge(null)
        setAboutOpen(false)
        setSettingsOpen(false)
        setSystemSettingsOpenState(false)
        setDiagnosticsOpen(false)
        setExportLibraryOpen(false)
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
    <div
      className="app"
      onDragEnter={handleAppDragEnter}
      onDragOver={handleAppDragOver}
      onDragLeave={handleAppDragLeave}
      onDrop={handleAppDrop}
    >
      <Toolbar
        dirty={dirty}
        saveStatus={saveStatus}
        onSave={handleSave}
        onSaveAs={handleSaveAs}
        onLoad={handleOpenFileDialog}
        onNew={handleNewProject}
        onExportReport={() => void handleExportReport()}
        onExportLibrary={() => setExportLibraryOpen(true)}
        onOpenRecent={(id) => void handleOpenRecent(id)}
        onOpenDraftRecovery={() => setDraftDialogOpen(true)}
        onClearRecent={() => setConfirmClearRecentOpen(true)}
        onOpenSettings={() => setSettingsOpen(true)}
        onOpenSystemSettings={() => setSystemSettingsOpenState(true)}
        onOpenDiagnostics={() => setDiagnosticsOpen(true)}
        onOpenExamples={() => setExamplesOpen(true)}
      />
      <NoticeBar />
      {hasRecoveryDraft && activeDraft && (
        <div className="draft-recovery-banner" data-testid="draft-recovery-banner" role="status">
          <span>
            发现未保存的工程草稿：<strong>{activeDraft.projectName}</strong> ·{' '}
            {formatDraftTime(activeDraft.savedAt)}
          </span>
          <div className="draft-recovery-banner-actions">
            <button
              className="btn btn-small"
              type="button"
              data-testid="discard-draft"
              onClick={() => void handleDiscardActiveDraft()}
            >
              丢弃
            </button>
            <button
              className="btn btn-small btn-primary"
              type="button"
              data-testid="restore-draft"
              onClick={() => void handleRestoreActiveDraft()}
            >
              恢复草稿
            </button>
          </div>
        </div>
      )}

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

      <Workspace
        emptyActions={{
          onOpenProject: () => void handleOpenFileDialog(),
          onOpenExamples: () => setExamplesOpen(true),
          recent: recentProjects,
          onOpenRecent: (id) => void handleOpenRecent(id),
        }}
      />

      <ScopePanel />

      <AppFooter onOpenAbout={() => setAboutOpen(true)} />

      <ProjectSettingsDialog open={settingsOpen} onClose={() => setSettingsOpen(false)} />
      <SystemSettingsDialog
        open={systemSettingsOpen}
        onClose={() => setSystemSettingsOpenState(false)}
      />
      <DiagnosticsDialog open={diagnosticsOpen} onClose={() => setDiagnosticsOpen(false)} />
      {exportLibraryOpen && <ExportLibraryDialog onClose={() => setExportLibraryOpen(false)} />}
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
      {conflictRequest && (
        <FileConflictDialog
          info={conflictRequest.info}
          onDecision={(decision) => settleConflict(decision)}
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
      {confirmClearRecentOpen && (
        <ConfirmDialog
          title="清除最近工程"
          message="将清除浏览器中保存的最近工程记录与本地副本，不会删除磁盘上的工程文件。确定清除吗？"
          confirmLabel="清除"
          danger
          onCancel={() => setConfirmClearRecentOpen(false)}
          onConfirm={() => {
            setConfirmClearRecentOpen(false)
            void handleClearRecentProjects()
          }}
        />
      )}
      {draftDialogOpen && (
        <DraftRecoveryDialog
          activeDraft={activeDraft}
          backups={backups}
          onRestoreActive={() => void handleRestoreActiveDraft(true)}
          onRestoreBackup={(id) => void handleRestoreBackupDraft(id)}
          onDiscardActive={() => void handleDiscardActiveDraft()}
          onClose={() => setDraftDialogOpen(false)}
        />
      )}
      {fileDragActive && (
        <div className="file-drop-overlay" data-testid="file-drop-overlay" aria-hidden="true">
          <div className="file-drop-card">
            <strong>松开以打开工程 JSON</strong>
            <span>打开前会检查当前工程是否有未保存修改</span>
          </div>
        </div>
      )}
      <ComponentEditor />
      <TutorialOverlay
        onLoadPractice={handleLoadPractice}
        onLoadLesson={handleLoadTutorialLesson}
      />
    </div>
  )
}
