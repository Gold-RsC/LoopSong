import type { FileSystemFileHandleLike } from '../lib/fileSystem'

export type ProjectSource = 'untitled' | 'file' | 'example' | 'tutorial' | 'recent'

export interface DraftRecord {
  id: string
  kind: 'active' | 'backup'
  projectName: string
  fileName: string | null
  source: ProjectSource
  projectJson: string
  signature: string
  lastSavedSignature: string
  lastSavedAt: string | null
  savedAt: number
  dirty: boolean
  suggestedName: string
  recentId: string | null
  lastKnownMtime: number | null
  bound: boolean
}

export interface DraftSummary {
  id: string
  projectName: string
  fileName: string | null
  source: ProjectSource
  savedAt: number
  dirty: boolean
}

export interface RecentProjectRecord {
  id: string
  name: string
  fileName: string | null
  updatedAt: string
  lastOpenedAt: number
  snapshotJson: string
  hasHandle: boolean
}

export interface RecentProjectSummary {
  id: string
  name: string
  fileName: string | null
  updatedAt: string
  lastOpenedAt: number
  hasHandle: boolean
}

const DB_NAME = 'loopsong-files'
const DB_VERSION = 1
export const MAX_RECENT_PROJECTS = 8
export const MAX_DRAFT_BACKUPS = 3

export const DRAFTS_STORE = 'drafts'
export const RECENT_STORE = 'recent'
export const HANDLES_STORE = 'handles'

let dbPromise: Promise<IDBDatabase | null> | null = null

function openFileDatabase(): Promise<IDBDatabase | null> {
  if (dbPromise) {
    return dbPromise
  }
  dbPromise = new Promise<IDBDatabase | null>((resolve) => {
    if (typeof indexedDB === 'undefined') {
      resolve(null)
      return
    }
    try {
      const request = indexedDB.open(DB_NAME, DB_VERSION)
      request.onupgradeneeded = () => {
        const db = request.result
        if (!db.objectStoreNames.contains(DRAFTS_STORE)) {
          db.createObjectStore(DRAFTS_STORE, { keyPath: 'id' })
        }
        if (!db.objectStoreNames.contains(RECENT_STORE)) {
          db.createObjectStore(RECENT_STORE, { keyPath: 'id' })
        }
        if (!db.objectStoreNames.contains(HANDLES_STORE)) {
          db.createObjectStore(HANDLES_STORE, { keyPath: 'id' })
        }
      }
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => resolve(null)
      request.onblocked = () => resolve(null)
    } catch {
      resolve(null)
    }
  })
  return dbPromise
}

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('IndexedDB 请求失败'))
  })
}

function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve()
    transaction.onerror = () => reject(transaction.error ?? new Error('IndexedDB 事务失败'))
    transaction.onabort = () => reject(transaction.error ?? new Error('IndexedDB 事务中止'))
  })
}

async function withDatabase<T>(fallback: T, work: (db: IDBDatabase) => Promise<T>): Promise<T> {
  const db = await openFileDatabase()
  if (!db) {
    return fallback
  }
  try {
    return await work(db)
  } catch {
    return fallback
  }
}

async function getAllRecords<T>(storeName: string): Promise<T[]> {
  return withDatabase<T[]>([], async (db) => {
    const transaction = db.transaction(storeName, 'readonly')
    const records = await requestToPromise<T[]>(transaction.objectStore(storeName).getAll())
    return Array.isArray(records) ? records : []
  })
}

async function putRecord(storeName: string, record: unknown): Promise<boolean> {
  return withDatabase(false, async (db) => {
    const transaction = db.transaction(storeName, 'readwrite')
    transaction.objectStore(storeName).put(record)
    await transactionDone(transaction)
    return true
  })
}

async function deleteRecord(storeName: string, id: string): Promise<boolean> {
  return withDatabase(false, async (db) => {
    const transaction = db.transaction(storeName, 'readwrite')
    transaction.objectStore(storeName).delete(id)
    await transactionDone(transaction)
    return true
  })
}

async function clearStore(storeName: string): Promise<boolean> {
  return withDatabase(false, async (db) => {
    const transaction = db.transaction(storeName, 'readwrite')
    transaction.objectStore(storeName).clear()
    await transactionDone(transaction)
    return true
  })
}

export function draftToSummary(record: DraftRecord): DraftSummary {
  return {
    id: record.id,
    projectName: record.projectName,
    fileName: record.fileName,
    source: record.source,
    savedAt: record.savedAt,
    dirty: record.dirty,
  }
}

export function recentToSummary(record: RecentProjectRecord): RecentProjectSummary {
  return {
    id: record.id,
    name: record.name,
    fileName: record.fileName,
    updatedAt: record.updatedAt,
    lastOpenedAt: record.lastOpenedAt,
    hasHandle: record.hasHandle,
  }
}

export async function loadDraftRecords(): Promise<DraftRecord[]> {
  const records = await getAllRecords<DraftRecord>(DRAFTS_STORE)
  return records.sort((left, right) => {
    if (left.kind !== right.kind) {
      return left.kind === 'active' ? -1 : 1
    }
    return right.savedAt - left.savedAt
  })
}

export async function putDraftRecord(record: DraftRecord): Promise<boolean> {
  return putRecord(DRAFTS_STORE, record)
}

export async function deleteDraftRecord(id: string): Promise<boolean> {
  return deleteRecord(DRAFTS_STORE, id)
}

export async function clearDraftRecords(): Promise<boolean> {
  return clearStore(DRAFTS_STORE)
}

export async function loadRecentRecords(): Promise<RecentProjectRecord[]> {
  const records = await getAllRecords<RecentProjectRecord>(RECENT_STORE)
  return records.sort((left, right) => right.lastOpenedAt - left.lastOpenedAt)
}

export async function getRecentRecord(id: string): Promise<RecentProjectRecord | null> {
  return withDatabase<RecentProjectRecord | null>(null, async (db) => {
    const transaction = db.transaction(RECENT_STORE, 'readonly')
    const result = await requestToPromise<RecentProjectRecord | undefined>(
      transaction.objectStore(RECENT_STORE).get(id),
    )
    return result ?? null
  })
}

export async function pruneRecentRecords(
  max = MAX_RECENT_PROJECTS,
): Promise<RecentProjectRecord[]> {
  const records = await loadRecentRecords()
  const removed = records.slice(max)
  for (const record of removed) {
    await deleteRecord(RECENT_STORE, record.id)
    await deleteHandleRecord(record.id)
  }
  return records.slice(0, max)
}

/** 写入最近工程记录并按时间裁剪到最多 max 条；返回保留后的列表。 */
export async function saveRecentRecord(
  record: RecentProjectRecord,
  max = MAX_RECENT_PROJECTS,
): Promise<RecentProjectRecord[]> {
  await putRecord(RECENT_STORE, record)
  return pruneRecentRecords(max)
}

export async function deleteRecentRecord(id: string): Promise<boolean> {
  const removed = await deleteRecord(RECENT_STORE, id)
  await deleteHandleRecord(id)
  return removed
}

export async function clearRecentRecords(): Promise<boolean> {
  return clearStore(RECENT_STORE)
}

interface HandleEntry {
  id: string
  handle: FileSystemFileHandleLike
}

/** 保存文件句柄（Chromium 下 FileSystemFileHandle 可结构化克隆）；失败时静默降级。 */
export async function saveHandleRecord(
  id: string,
  handle: FileSystemFileHandleLike,
): Promise<boolean> {
  return putRecord(HANDLES_STORE, { id, handle } satisfies HandleEntry)
}

export async function getHandleRecord(id: string): Promise<FileSystemFileHandleLike | null> {
  return withDatabase<FileSystemFileHandleLike | null>(null, async (db) => {
    const transaction = db.transaction(HANDLES_STORE, 'readonly')
    const entry = await requestToPromise<HandleEntry | undefined>(
      transaction.objectStore(HANDLES_STORE).get(id),
    )
    return entry?.handle ?? null
  })
}

export async function deleteHandleRecord(id: string): Promise<boolean> {
  return deleteRecord(HANDLES_STORE, id)
}

export async function clearHandleRecords(): Promise<boolean> {
  return clearStore(HANDLES_STORE)
}

export interface StorageEstimateLike {
  usage: number
  quota: number
}

export async function getFileStorageEstimate(): Promise<StorageEstimateLike | null> {
  if (typeof navigator === 'undefined' || !navigator.storage?.estimate) {
    return null
  }
  try {
    const estimate = await navigator.storage.estimate()
    if (typeof estimate.usage !== 'number' || typeof estimate.quota !== 'number') {
      return null
    }
    return { usage: estimate.usage, quota: estimate.quota }
  } catch {
    return null
  }
}
