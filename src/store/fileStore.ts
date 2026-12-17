import { create } from 'zustand'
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
import { encodeProject, type Project } from '../schema/project'
import { downloadText, projectSignature, sanitizeFileName } from './persistence'
import { useProjectStore } from './projectStore'

export type ProjectSource = 'untitled' | 'file' | 'example' | 'tutorial' | 'recent'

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

export interface SaveProjectOptions {
  forceDialog?: boolean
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
  loadProjectAs: (project: Project, options: LoadProjectAsOptions) => Project
  startNewProject: () => Project
  saveProject: (options?: SaveProjectOptions) => Promise<SaveOutcome>
  saveProjectAs: () => Promise<SaveOutcome>
  handleProjectChanged: () => void
}

let activeHandle: FileSystemFileHandleLike | null = null
let suppressProjectChange = false
let signatureTimer: ReturnType<typeof setTimeout> | null = null
let unsubscribeProject: (() => void) | null = null

function clearSignatureTimer(): void {
  if (signatureTimer !== null) {
    clearTimeout(signatureTimer)
    signatureTimer = null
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

  handleProjectChanged: () => {
    if (suppressProjectChange) {
      return
    }
    const state = get()
    if (state.saveStatus === 'saving') {
      return
    }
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
  },

  loadProjectAs: (project, options) => {
    clearSignatureTimer()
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
      recentId: options.recentId ?? null,
    })
    return loaded
  },

  startNewProject: () => {
    clearSignatureTimer()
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
    const project = useProjectStore.getState().project
    const capturedSignature = projectSignature(project)
    const savedAt = new Date().toISOString()
    const savedJson = encodeProject(project, savedAt)
    const suggestedName = state.fileName ?? state.suggestedName ?? defaultProjectFileName(project)
    set({ saveStatus: 'saving', errorMessage: null })

    let handle = activeHandle
    let targetName = suggestedName
    let method: 'handle' | 'download'
    let wroteMtime: number | null = null

    try {
      if (!options.forceDialog && handle) {
        await ensureWritePermission(handle)
        await writeHandleText(handle, savedJson)
        method = 'handle'
        targetName = handle.name
        try {
          wroteMtime = (await handle.getFile()).lastModified
        } catch {
          wroteMtime = null
        }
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
          try {
            wroteMtime = (await picked.getFile()).lastModified
          } catch {
            wroteMtime = null
          }
        } else {
          downloadText(targetName, savedJson, 'application/json')
          method = 'download'
          activeHandle = null
          handle = null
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
      })
      return { ok: true, method, fileName: targetName }
    } catch (error) {
      const message = describeFileSystemError(error)
      set({ saveStatus: 'error', errorMessage: message })
      return { ok: false, error: message }
    }
  },

  saveProjectAs: () => get().saveProject({ forceDialog: true }),
}))

/** 订阅 projectStore 的工程变化，驱动脏标记。返回清理函数（兼容 React StrictMode）。 */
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
  return () => {
    unsubscribeProject?.()
    unsubscribeProject = null
  }
}
