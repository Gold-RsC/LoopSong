import { create } from 'zustand'
import { hydrateBuiltinProject } from '../components/hydrate'
import {
  describeFileSystemError,
  FilePickerCanceledError,
  pickSaveProjectFile,
  queryWritePermission,
  requestWritePermission,
  supportsFileSystemAccess,
  writeHandleText,
  type FileSystemFileHandleLike,
} from '../lib/fileSystem'
import { decodeProject, encodeProject, type Project } from '../schema/project'
import { validateProject, type ValidationIssue } from '../schema/validate'
import { useTutorialStore } from './tutorialStore'
import { useUiStore } from './uiStore'
import { useViewStore } from './viewStore'
import {
  clearDraftRecords,
  clearRecentRecords,
  deleteDraftRecord,
  deleteHandleRecord,
  draftToSummary,
  getHandleRecord,
  getRecentRecord,
  loadDraftRecords,
  loadRecentRecords,
  putDraftRecord,
  recentToSummary,
  saveHandleRecord,
  saveRecentRecord,
  type DraftRecord,
  type DraftSummary,
  type ProjectSource,
  type RecentProjectRecord,
  type RecentProjectSummary,
} from './fileStorage'
import { downloadText, projectSignature, sanitizeFileName } from './persistence'
import { useProjectStore } from './projectStore'

export type { ProjectSource } from './fileStorage'

export type FileSaveStatus = 'clean' | 'dirty' | 'saving' | 'error'

export interface SaveOutcome {
  ok: boolean
  canceled?: boolean
  method?: 'handle' | 'download'
  fileName?: string
  error?: string
}

export interface LoadProjectAsOptions {
  source: ProjectSource
  fileName?: string | null
  handle?: FileSystemFileHandleLike | null
  clean?: boolean
  lastSavedAt?: string | null
  lastSavedSignature?: string | null
  suggestedName?: string
  lastKnownMtime?: number | null
  recentId?: string | null
}

export type ConflictDecision = 'overwrite' | 'save-as' | 'cancel'

export interface FileConflictInfo {
  fileName: string
  lastKnownModified: number
  externalModified: number
}

export interface SaveProjectOptions {
  forceDialog?: boolean
  resolveConflict?: (info: FileConflictInfo) => Promise<ConflictDecision>
}

export interface RestoreDraftResult {
  project: Project
  name: string
  issues: ValidationIssue[]
}

interface TutorialReturnSnapshot {
  project: Project
  source: ProjectSource
  fileName: string | null
  bound: boolean
  saveStatus: FileSaveStatus
  lastSavedAt: string | null
  lastSavedSignature: string | null
  suggestedName: string
  errorMessage: string | null
  lastKnownMtime: number | null
  recentId: string | null
  handle: FileSystemFileHandleLike | null
}

export function defaultProjectFileName(project: Pick<Project, 'meta'>): string {
  return `${sanitizeFileName(project.meta.name || '未命名工程')}.json`
}

interface FileStoreState {
  source: ProjectSource
  fileName: string | null
  bound: boolean
  saveStatus: FileSaveStatus
  lastSavedAt: string | null
  lastSavedSignature: string | null
  suggestedName: string
  errorMessage: string | null
  lastKnownMtime: number | null
  recentId: string | null
  recent: RecentProjectSummary[]
  activeDraft: DraftSummary | null
  backups: DraftSummary[]
  hasRecoveryDraft: boolean
  storageReady: boolean
  draftError: string | null
  loadProjectAs: (project: Project, options: LoadProjectAsOptions) => Project
  startNewProject: () => Project
  saveProject: (options?: SaveProjectOptions) => Promise<SaveOutcome>
  saveProjectAs: () => Promise<SaveOutcome>
  handleProjectChanged: () => void
  restoreActiveDraft: () => Promise<RestoreDraftResult | null>
  discardActiveDraft: () => Promise<void>
  restoreBackupDraft: (id: string) => Promise<RestoreDraftResult | null>
  clearDraftHistory: () => Promise<void>
  clearRecentProjects: () => Promise<void>
  beginTutorialSession: () => void
  restoreTutorialReturn: () => Project | null
}

export const AUTO_DRAFT_DEBOUNCE_MS = 1200

let activeHandle: FileSystemFileHandleLike | null = null
let suppressProjectChange = false
let signatureTimer: ReturnType<typeof setTimeout> | null = null
let draftTimer: ReturnType<typeof setTimeout> | null = null
let unsubscribeProject: (() => void) | null = null
let storageLoadStarted = false
let draftGeneration = 0
let backupCounter = 0
let activeDraftRecord: DraftRecord | null = null
let backupRecords: DraftRecord[] = []
let tutorialReturn: TutorialReturnSnapshot | null = null
let draftQueue: Promise<void> = Promise.resolve()
let draftWarningShown = false
let recentIdCounter = 0

function clearSignatureTimer(): void {
  if (signatureTimer !== null) {
    clearTimeout(signatureTimer)
    signatureTimer = null
  }
}

function clearDraftTimer(): void {
  if (draftTimer !== null) {
    clearTimeout(draftTimer)
    draftTimer = null
  }
}

function createRecentId(): string {
  recentIdCounter += 1
  return `recent-${Date.now().toString(36)}-${recentIdCounter.toString(36)}`
}

function enqueueDraftWork(work: () => Promise<void>): Promise<void> {
  draftQueue = draftQueue.then(work, work)
  return draftQueue
}

function resetActiveDraftInMemory(): void {
  draftGeneration += 1
  clearDraftTimer()
  activeDraftRecord = null
  useFileStore.setState({ activeDraft: null, hasRecoveryDraft: false })
}

function clearActiveDraftState(): Promise<void> {
  resetActiveDraftInMemory()
  return enqueueDraftWork(async () => {
    await deleteDraftRecord('active')
  })
}

function notifyDraftWarning(message: string): void {
  useFileStore.setState({ draftError: message })
  if (!draftWarningShown) {
    draftWarningShown = true
    useUiStore.getState().pushNotice(message, 'warning')
  }
}

function restoreStatusAfterCancel(): void {
  const state = useFileStore.getState()
  const current = useProjectStore.getState().project
  const signature = projectSignature(current)
  useFileStore.setState({
    saveStatus: signature === state.lastSavedSignature ? 'clean' : 'dirty',
    errorMessage: null,
  })
  scheduleAutoDraftWrite()
}

async function getHandleModifiedTime(handle: FileSystemFileHandleLike): Promise<number | null> {
  try {
    return (await handle.getFile()).lastModified
  } catch {
    return null
  }
}

async function ensureWritePermission(handle: FileSystemFileHandleLike): Promise<void> {
  let permission = await queryWritePermission(handle)
  if (permission !== 'granted') {
    permission = await requestWritePermission(handle)
  }
  if (permission !== 'granted') {
    throw new Error('没有写入该文件的权限，请使用「另存为…」')
  }
}

async function upsertRecentProject(params: {
  id: string
  name: string
  fileName: string | null
  updatedAt: string
  snapshotJson: string
  handle: FileSystemFileHandleLike | null
}): Promise<void> {
  try {
    const existing = await getRecentRecord(params.id)
    let hasHandle = false
    if (params.handle) {
      hasHandle = await saveHandleRecord(params.id, params.handle)
    }
    const record: RecentProjectRecord = {
      id: params.id,
      name: params.name,
      fileName: params.fileName,
      updatedAt: params.updatedAt,
      lastOpenedAt: Date.now(),
      snapshotJson: params.snapshotJson,
      hasHandle: params.handle ? hasHandle : (existing?.hasHandle ?? false),
    }
    const kept = await saveRecentRecord(record)
    useFileStore.setState({ recent: kept.map(recentToSummary) })
  } catch {
    // 最近工程写入失败不影响主流程
  }
}

async function flushAutoDraftWrite(): Promise<void> {
  const state = useFileStore.getState()
  if (state.source === 'tutorial' || useTutorialStore.getState().open) {
    return
  }
  if (!useViewStore.getState().autoDraftEnabled) {
    return
  }
  const project = useProjectStore.getState().project
  const signature = projectSignature(project)
  if (signature === state.lastSavedSignature) {
    if (activeDraftRecord || state.activeDraft || state.hasRecoveryDraft) {
      await clearActiveDraftState()
    }
    return
  }
  const generationAtStart = draftGeneration
  const now = Date.now()
  const record: DraftRecord = {
    id: 'active',
    kind: 'active',
    projectName: project.meta.name,
    fileName: state.fileName,
    source: state.source,
    projectJson: JSON.stringify(project, null, 2),
    signature,
    lastSavedSignature: state.lastSavedSignature ?? signature,
    lastSavedAt: state.lastSavedAt,
    savedAt: now,
    dirty: true,
    suggestedName: state.suggestedName,
    recentId: state.recentId,
    lastKnownMtime: state.lastKnownMtime,
    bound: state.bound,
  }
  await enqueueDraftWork(async () => {
    if (generationAtStart !== draftGeneration) {
      return
    }
    let nextBackups = backupRecords
    if (activeDraftRecord && activeDraftRecord.signature !== record.signature) {
      const previousActive = activeDraftRecord
      const duplicateLatest = backupRecords[0]?.signature === previousActive.signature
      if (!duplicateLatest) {
        backupCounter += 1
        const backup: DraftRecord = {
          ...previousActive,
          id: `backup-${now}-${backupCounter}`,
          kind: 'backup',
          savedAt: now,
          dirty: true,
        }
        await putDraftRecord(backup)
        nextBackups = [backup, ...backupRecords].slice(0, 3)
        const keptIds = new Set(nextBackups.map((entry) => entry.id))
        for (const oldBackup of backupRecords) {
          if (!keptIds.has(oldBackup.id)) {
            await deleteDraftRecord(oldBackup.id)
          }
        }
      }
    }
    const written = await putDraftRecord(record)
    if (!written) {
      notifyDraftWarning('自动草稿未能写入本地存储；可手动保存工程 JSON 备份')
      return
    }
    if (generationAtStart !== draftGeneration) {
      return
    }
    activeDraftRecord = record
    backupRecords = nextBackups
    useFileStore.setState({
      activeDraft: draftToSummary(record),
      backups: nextBackups.map(draftToSummary),
      draftError: null,
    })
  })
}

function scheduleAutoDraftWrite(): void {
  clearDraftTimer()
  if (useTutorialStore.getState().open) {
    return
  }
  const state = useFileStore.getState()
  if (state.source === 'tutorial' || !useViewStore.getState().autoDraftEnabled) {
    return
  }
  draftTimer = setTimeout(() => {
    draftTimer = null
    void flushAutoDraftWrite()
  }, AUTO_DRAFT_DEBOUNCE_MS)
}

async function hydrateStoredFileState(): Promise<void> {
  try {
    const [drafts, recent] = await Promise.all([loadDraftRecords(), loadRecentRecords()])
    let active = drafts.find((record) => record.kind === 'active') ?? null
    const backups = drafts.filter((record) => record.kind === 'backup').slice(0, 3)
    for (const record of drafts) {
      if (record.kind === 'backup' && !backups.some((entry) => entry.id === record.id)) {
        void deleteDraftRecord(record.id)
      }
    }
    if (active && !active.dirty) {
      void deleteDraftRecord(active.id)
      active = null
    }
    activeDraftRecord = active
    backupRecords = backups
    useFileStore.setState({
      recent: recent.map(recentToSummary),
      activeDraft: active ? draftToSummary(active) : null,
      backups: backups.map(draftToSummary),
      hasRecoveryDraft: Boolean(active?.dirty),
      storageReady: true,
    })
  } catch {
    useFileStore.setState({ storageReady: true })
  }
}

async function parseDraftProject(record: DraftRecord): Promise<RestoreDraftResult | null> {
  try {
    const decoded = hydrateBuiltinProject(decodeProject(record.projectJson))
    const issues = validateProject(decoded)
    return { project: decoded, name: record.projectName, issues }
  } catch (error) {
    const message = error instanceof Error ? error.message : '草稿解析失败'
    useFileStore.setState({ draftError: message })
    return null
  }
}

const initialProject = useProjectStore.getState().project
const initialSignature = projectSignature(initialProject)

export const useFileStore = create<FileStoreState>()((set, get) => ({
  source: 'untitled',
  fileName: null,
  bound: false,
  saveStatus: 'clean',
  lastSavedAt: null,
  lastSavedSignature: initialSignature,
  suggestedName: defaultProjectFileName(initialProject),
  errorMessage: null,
  lastKnownMtime: null,
  recentId: null,
  recent: [],
  activeDraft: null,
  backups: [],
  hasRecoveryDraft: false,
  storageReady: false,
  draftError: null,

  handleProjectChanged: () => {
    if (suppressProjectChange) {
      return
    }
    const state = get()
    if (state.saveStatus !== 'saving') {
      if (state.saveStatus !== 'dirty') {
        set({ saveStatus: 'dirty', errorMessage: null })
      }
      clearSignatureTimer()
      signatureTimer = setTimeout(() => {
        signatureTimer = null
        const currentState = useFileStore.getState()
        if (currentState.saveStatus === 'saving') {
          return
        }
        const signature = projectSignature(useProjectStore.getState().project)
        if (signature === currentState.lastSavedSignature) {
          if (currentState.saveStatus !== 'clean') {
            useFileStore.setState({ saveStatus: 'clean', errorMessage: null })
          }
        } else if (currentState.saveStatus !== 'dirty') {
          useFileStore.setState({ saveStatus: 'dirty' })
        }
      }, 120)
    }
    scheduleAutoDraftWrite()
  },

  loadProjectAs: (project, options) => {
    clearSignatureTimer()
    if (options.source !== 'tutorial') {
      void clearActiveDraftState()
    }
    suppressProjectChange = true
    try {
      useProjectStore.getState().loadProject(project)
    } finally {
      suppressProjectChange = false
    }
    const loaded = useProjectStore.getState().project
    activeHandle = options.handle ?? null
    const signature = projectSignature(loaded)
    const clean = options.clean !== false
    const isFileLike = options.source === 'file' || options.source === 'recent'
    const recentId = isFileLike ? (options.recentId ?? createRecentId()) : null
    set({
      source: options.source,
      fileName: options.fileName ?? options.handle?.name ?? null,
      bound: Boolean(options.handle),
      saveStatus: clean ? 'clean' : 'dirty',
      lastSavedAt: options.lastSavedAt ?? null,
      lastSavedSignature: options.lastSavedSignature ?? signature,
      suggestedName: options.suggestedName ?? defaultProjectFileName(loaded),
      errorMessage: null,
      lastKnownMtime: options.lastKnownMtime ?? null,
      recentId,
    })
    if (recentId) {
      void upsertRecentProject({
        id: recentId,
        name: loaded.meta.name,
        fileName: options.fileName ?? options.handle?.name ?? null,
        updatedAt: loaded.meta.updatedAt,
        snapshotJson: JSON.stringify(loaded, null, 2),
        handle: options.handle ?? null,
      })
    }
    return loaded
  },

  startNewProject: () => {
    clearSignatureTimer()
    void clearActiveDraftState()
    suppressProjectChange = true
    try {
      useProjectStore.getState().newProject()
    } finally {
      suppressProjectChange = false
    }
    const loaded = useProjectStore.getState().project
    activeHandle = null
    set({
      source: 'untitled',
      fileName: null,
      bound: false,
      saveStatus: 'clean',
      lastSavedAt: null,
      lastSavedSignature: projectSignature(loaded),
      suggestedName: defaultProjectFileName(loaded),
      errorMessage: null,
      lastKnownMtime: null,
      recentId: null,
    })
    return loaded
  },

  saveProject: async (options = {}) => {
    const state = get()
    if (state.saveStatus === 'saving') {
      return { ok: false, error: '正在保存，请稍候' }
    }
    clearDraftTimer()
    const project = useProjectStore.getState().project
    const capturedSignature = projectSignature(project)
    const savedAt = new Date().toISOString()
    const savedJson = encodeProject(project, savedAt)
    const suggestedName = state.fileName ?? state.suggestedName ?? defaultProjectFileName(project)
    const tutorialOpen = useTutorialStore.getState().open
    set({ saveStatus: 'saving', errorMessage: null })

    let handle = activeHandle
    let targetName = suggestedName
    let method: 'handle' | 'download'
    let wroteMtime: number | null = null
    let nextRecentId = state.recentId
    let bindingChanged = Boolean(options.forceDialog)

    try {
      let useExistingHandle = !options.forceDialog && handle !== null
      if (useExistingHandle && handle) {
        await ensureWritePermission(handle)
        const externalModified = await getHandleModifiedTime(handle)
        if (
          state.lastKnownMtime !== null &&
          externalModified !== null &&
          externalModified !== state.lastKnownMtime
        ) {
          const decision: ConflictDecision = options.resolveConflict
            ? await options.resolveConflict({
                fileName: handle.name,
                lastKnownModified: state.lastKnownMtime,
                externalModified,
              })
            : 'cancel'
          if (decision === 'cancel') {
            restoreStatusAfterCancel()
            return { ok: false, canceled: true }
          }
          if (decision === 'save-as') {
            useExistingHandle = false
            bindingChanged = true
          }
        }
      }
      if (useExistingHandle && handle) {
        await writeHandleText(handle, savedJson)
        method = 'handle'
        targetName = handle.name
        if (!nextRecentId) {
          nextRecentId = createRecentId()
        }
        wroteMtime = await getHandleModifiedTime(handle)
      } else {
        let picked: FileSystemFileHandleLike | null = null
        if (supportsFileSystemAccess()) {
          try {
            picked = await pickSaveProjectFile(suggestedName)
          } catch (error) {
            if (error instanceof FilePickerCanceledError) {
              restoreStatusAfterCancel()
              return { ok: false, canceled: true }
            }
            const fallbackable =
              error instanceof Error &&
              ['NotAllowedError', 'SecurityError', 'TypeError'].includes(error.name)
            if (!fallbackable) {
              throw error
            }
            picked = null
          }
        }
        if (picked) {
          await writeHandleText(picked, savedJson)
          handle = picked
          activeHandle = picked
          targetName = picked.name
          method = 'handle'
          if (bindingChanged || !nextRecentId) {
            nextRecentId = createRecentId()
          }
          wroteMtime = await getHandleModifiedTime(picked)
        } else {
          downloadText(targetName, savedJson, 'application/json')
          method = 'download'
          activeHandle = null
          handle = null
          if (bindingChanged || !nextRecentId) {
            nextRecentId = createRecentId()
          }
        }
      }

      const currentProject = useProjectStore.getState().project
      const stillSame = projectSignature(currentProject) === capturedSignature
      if (stillSame) {
        suppressProjectChange = true
        try {
          useProjectStore.getState().markProjectSaved(savedAt)
        } finally {
          suppressProjectChange = false
        }
      }
      const bound = method === 'handle' && handle !== null
      const updatedProject = useProjectStore.getState().project
      set({
        source: 'file',
        fileName: targetName,
        bound,
        suggestedName: defaultProjectFileName(updatedProject),
        lastSavedAt: savedAt,
        lastSavedSignature: capturedSignature,
        lastKnownMtime: wroteMtime,
        saveStatus: stillSame ? 'clean' : 'dirty',
        errorMessage: null,
        recentId: nextRecentId,
      })
      if (nextRecentId) {
        await upsertRecentProject({
          id: nextRecentId,
          name: project.meta.name,
          fileName: targetName,
          updatedAt: savedAt,
          snapshotJson: savedJson,
          handle: bound ? handle : null,
        })
      }
      if (!tutorialOpen) {
        if (stillSame) {
          await clearActiveDraftState()
        } else {
          scheduleAutoDraftWrite()
        }
      }
      return { ok: true, method, fileName: targetName }
    } catch (error) {
      const message = describeFileSystemError(error)
      set({ saveStatus: 'error', errorMessage: message })
      if (!tutorialOpen) {
        scheduleAutoDraftWrite()
      }
      return { ok: false, error: message }
    }
  },

  saveProjectAs: () => get().saveProject({ forceDialog: true }),

  restoreActiveDraft: async () => {
    const records = await loadDraftRecords()
    const record = records.find((entry) => entry.kind === 'active' && entry.dirty) ?? null
    if (!record) {
      return null
    }
    const parsed = await parseDraftProject(record)
    if (!parsed) {
      return null
    }
    draftGeneration += 1
    clearDraftTimer()
    suppressProjectChange = true
    try {
      useProjectStore.getState().loadProject(parsed.project)
    } finally {
      suppressProjectChange = false
    }
    const loaded = useProjectStore.getState().project
    const handle = record.recentId ? await getHandleRecord(record.recentId) : null
    activeHandle = handle
    const signature = projectSignature(loaded)
    activeDraftRecord = record
    set({
      source: record.source === 'tutorial' ? 'file' : record.source,
      fileName: record.fileName,
      bound: Boolean(handle),
      saveStatus: signature === record.lastSavedSignature ? 'clean' : 'dirty',
      lastSavedAt: record.lastSavedAt,
      lastSavedSignature: record.lastSavedSignature,
      suggestedName: record.suggestedName,
      errorMessage: null,
      lastKnownMtime: record.lastKnownMtime,
      recentId: record.recentId,
      activeDraft: draftToSummary(record),
      hasRecoveryDraft: false,
    })
    return { project: loaded, name: record.projectName, issues: parsed.issues }
  },

  discardActiveDraft: async () => {
    await clearActiveDraftState()
  },

  restoreBackupDraft: async (id) => {
    const records = await loadDraftRecords()
    const record = records.find((entry) => entry.kind === 'backup' && entry.id === id) ?? null
    if (!record) {
      return null
    }
    const parsed = await parseDraftProject(record)
    if (!parsed) {
      return null
    }
    draftGeneration += 1
    clearDraftTimer()
    suppressProjectChange = true
    try {
      useProjectStore.getState().loadProject(parsed.project)
    } finally {
      suppressProjectChange = false
    }
    const loaded = useProjectStore.getState().project
    const handle = record.recentId ? await getHandleRecord(record.recentId) : null
    activeHandle = handle
    const signature = projectSignature(loaded)
    const nextActive: DraftRecord = {
      ...record,
      id: 'active',
      kind: 'active',
      savedAt: Date.now(),
      dirty: signature !== record.lastSavedSignature,
      source: record.source === 'tutorial' ? 'file' : record.source,
    }
    activeDraftRecord = nextActive
    await enqueueDraftWork(async () => {
      await putDraftRecord(nextActive)
    })
    set({
      source: nextActive.source,
      fileName: nextActive.fileName,
      bound: Boolean(handle),
      saveStatus: nextActive.dirty ? 'dirty' : 'clean',
      lastSavedAt: nextActive.lastSavedAt,
      lastSavedSignature: nextActive.lastSavedSignature,
      suggestedName: nextActive.suggestedName,
      errorMessage: null,
      lastKnownMtime: nextActive.lastKnownMtime,
      recentId: nextActive.recentId,
      activeDraft: draftToSummary(nextActive),
      hasRecoveryDraft: false,
    })
    return { project: loaded, name: nextActive.projectName, issues: parsed.issues }
  },

  clearDraftHistory: async () => {
    resetActiveDraftInMemory()
    backupRecords = []
    set({ backups: [], draftError: null })
    await enqueueDraftWork(async () => {
      await clearDraftRecords()
    })
  },

  clearRecentProjects: async () => {
    const activeRecentId = activeDraftRecord?.recentId ?? null
    const currentRecent = useFileStore.getState().recent
    for (const record of currentRecent) {
      if (record.id !== activeRecentId) {
        await deleteHandleRecord(record.id)
      }
    }
    await clearRecentRecords()
    set({ recent: [] })
  },

  beginTutorialSession: () => {
    if (tutorialReturn || !useTutorialStore.getState().open) {
      return
    }
    const state = get()
    if (state.source === 'tutorial') {
      return
    }
    tutorialReturn = {
      project: structuredClone(useProjectStore.getState().project),
      source: state.source,
      fileName: state.fileName,
      bound: state.bound,
      saveStatus: state.saveStatus,
      lastSavedAt: state.lastSavedAt,
      lastSavedSignature: state.lastSavedSignature,
      suggestedName: state.suggestedName,
      errorMessage: state.errorMessage,
      lastKnownMtime: state.lastKnownMtime,
      recentId: state.recentId,
      handle: activeHandle,
    }
  },

  restoreTutorialReturn: () => {
    const snapshot = tutorialReturn
    if (!snapshot) {
      return null
    }
    tutorialReturn = null
    clearSignatureTimer()
    suppressProjectChange = true
    try {
      useProjectStore.getState().loadProject(snapshot.project)
    } finally {
      suppressProjectChange = false
    }
    const loaded = useProjectStore.getState().project
    activeHandle = snapshot.handle
    set({
      source: snapshot.source,
      fileName: snapshot.fileName,
      bound: snapshot.bound && activeHandle !== null,
      saveStatus: snapshot.saveStatus,
      lastSavedAt: snapshot.lastSavedAt,
      lastSavedSignature: snapshot.lastSavedSignature,
      suggestedName: snapshot.suggestedName,
      errorMessage: snapshot.errorMessage,
      lastKnownMtime: snapshot.lastKnownMtime,
      recentId: snapshot.recentId,
    })
    return loaded
  },
}))

/** 订阅 projectStore 的工程变化，驱动脏标记与自动草稿。返回清理函数（兼容 React StrictMode）。 */
export function initializeFileStore(): () => void {
  if (unsubscribeProject) {
    unsubscribeProject()
  }
  unsubscribeProject = useProjectStore.subscribe((state, previous) => {
    if (state.project === previous.project) {
      return
    }
    useFileStore.getState().handleProjectChanged()
  })
  if (!storageLoadStarted) {
    storageLoadStarted = true
    void hydrateStoredFileState()
  }
  return () => {
    unsubscribeProject?.()
    unsubscribeProject = null
  }
}
