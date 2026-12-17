/**
 * 本地文件读写适配层：
 * - 支持 File System Access API 的浏览器直接读写本地文件句柄；
 * - 不支持的环境由调用方降级为隐藏 input 与下载副本。
 */

export interface FilePickerAcceptType {
  description?: string
  accept: Record<string, string[]>
}

export interface FileSystemWritableFileStreamLike {
  write(data: string | Blob | BufferSource): Promise<void>
  close(): Promise<void>
  abort?(): Promise<void>
}

export interface FileSystemFileHandleLike {
  kind: 'file'
  name: string
  getFile(): Promise<File>
  createWritable(options?: {
    keepExistingData?: boolean
  }): Promise<FileSystemWritableFileStreamLike>
  queryPermission?(descriptor?: { mode?: 'read' | 'readwrite' }): Promise<PermissionState>
  requestPermission?(descriptor?: { mode?: 'read' | 'readwrite' }): Promise<PermissionState>
}

interface FilePickerWindow extends Window {
  showOpenFilePicker?: (options?: {
    multiple?: boolean
    excludeAcceptAllOption?: boolean
    types?: FilePickerAcceptType[]
  }) => Promise<FileSystemFileHandleLike[]>
  showSaveFilePicker?: (options?: {
    suggestedName?: string
    excludeAcceptAllOption?: boolean
    types?: FilePickerAcceptType[]
  }) => Promise<FileSystemFileHandleLike>
}

export const PROJECT_FILE_PICKER_TYPES: FilePickerAcceptType[] = [
  {
    description: 'LoopSong 工程 JSON',
    accept: { 'application/json': ['.json'] },
  },
]

export class FilePickerCanceledError extends Error {
  constructor() {
    super('已取消文件选择')
    this.name = 'FilePickerCanceledError'
  }
}

export function isAbortError(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error.name === 'AbortError' || error.message.toLowerCase().includes('abort'))
  )
}

export function supportsFileSystemAccess(): boolean {
  if (typeof window === 'undefined') {
    return false
  }
  if (!window.isSecureContext) {
    return false
  }
  const pickerWindow = window as unknown as FilePickerWindow
  return (
    typeof pickerWindow.showOpenFilePicker === 'function' &&
    typeof pickerWindow.showSaveFilePicker === 'function'
  )
}

export async function pickOpenProjectFile(): Promise<{
  handle: FileSystemFileHandleLike
  file: File
} | null> {
  const pickerWindow = window as unknown as FilePickerWindow
  if (!supportsFileSystemAccess() || !pickerWindow.showOpenFilePicker) {
    return null
  }
  try {
    const handles = await pickerWindow.showOpenFilePicker({
      multiple: false,
      excludeAcceptAllOption: false,
      types: PROJECT_FILE_PICKER_TYPES,
    })
    const handle = handles[0]
    if (!handle) {
      return null
    }
    const file = await handle.getFile()
    return { handle, file }
  } catch (error) {
    if (isAbortError(error)) {
      throw new FilePickerCanceledError()
    }
    throw error
  }
}

export async function pickSaveProjectFile(
  suggestedName: string,
): Promise<FileSystemFileHandleLike | null> {
  const pickerWindow = window as unknown as FilePickerWindow
  if (!supportsFileSystemAccess() || !pickerWindow.showSaveFilePicker) {
    return null
  }
  try {
    return await pickerWindow.showSaveFilePicker({
      suggestedName,
      excludeAcceptAllOption: false,
      types: PROJECT_FILE_PICKER_TYPES,
    })
  } catch (error) {
    if (isAbortError(error)) {
      throw new FilePickerCanceledError()
    }
    throw error
  }
}

export async function pickSaveFileWithTypes(
  suggestedName: string,
  description: string,
  mime: string,
  extensions: string[],
): Promise<FileSystemFileHandleLike | null> {
  const pickerWindow = window as unknown as FilePickerWindow
  if (!supportsFileSystemAccess() || !pickerWindow.showSaveFilePicker) {
    return null
  }
  try {
    return await pickerWindow.showSaveFilePicker({
      suggestedName,
      excludeAcceptAllOption: false,
      types: [
        {
          description,
          accept: { [mime]: extensions },
        },
      ],
    })
  } catch (error) {
    if (isAbortError(error)) {
      throw new FilePickerCanceledError()
    }
    throw error
  }
}

export async function queryWritePermission(
  handle: FileSystemFileHandleLike,
): Promise<PermissionState> {
  if (typeof handle.queryPermission !== 'function') {
    return 'granted'
  }
  try {
    return await handle.queryPermission({ mode: 'readwrite' })
  } catch {
    return 'granted'
  }
}

export async function requestWritePermission(
  handle: FileSystemFileHandleLike,
): Promise<PermissionState> {
  if (typeof handle.requestPermission !== 'function') {
    return 'granted'
  }
  try {
    return await handle.requestPermission({ mode: 'readwrite' })
  } catch {
    return 'denied'
  }
}

export async function queryReadPermission(
  handle: FileSystemFileHandleLike,
): Promise<PermissionState> {
  if (typeof handle.queryPermission !== 'function') {
    return 'granted'
  }
  try {
    return await handle.queryPermission({ mode: 'read' })
  } catch {
    return 'granted'
  }
}

export async function requestReadPermission(
  handle: FileSystemFileHandleLike,
): Promise<PermissionState> {
  if (typeof handle.requestPermission !== 'function') {
    return 'granted'
  }
  try {
    return await handle.requestPermission({ mode: 'read' })
  } catch {
    return 'denied'
  }
}

export async function writeHandleText(
  handle: FileSystemFileHandleLike,
  text: string,
): Promise<void> {
  const writable = await handle.createWritable({ keepExistingData: false })
  try {
    await writable.write(text)
    await writable.close()
  } catch (error) {
    try {
      await writable.abort?.()
    } catch {
      // 忽略 abort 失败，保留原始错误
    }
    throw error
  }
}

export function describeFileSystemError(error: unknown): string {
  if (!(error instanceof Error)) {
    return String(error)
  }
  if (error.name === 'NotAllowedError' || error.name === 'SecurityError') {
    return '浏览器未允许访问该文件，请重试或使用「另存为…」'
  }
  if (error.name === 'NotFoundError') {
    return '原文件不存在或已被移动，请使用「另存为…」'
  }
  if (error.name === 'NoModificationAllowedError') {
    return '原文件当前无法写入，请使用「另存为…」'
  }
  if (error.name === 'QuotaExceededError') {
    return '本地存储空间不足，无法写入文件'
  }
  return error.message || '文件操作失败'
}
