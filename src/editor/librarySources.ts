export type LibrarySource = 'builtin' | 'project' | 'local'

export interface LibrarySourceSectionInfo {
  source: LibrarySource
  label: string
  hint: string
}

export const LIBRARY_SOURCE_SECTIONS: LibrarySourceSectionInfo[] = [
  { source: 'builtin', label: '内置库', hint: '随 LoopSong 内置提供' },
  { source: 'project', label: '工程库', hint: '来自当前工程定义' },
  { source: 'local', label: '本地库', hint: '保存在本机浏览器' },
]

/** 合并同一分组内条目的来源：内置 > 工程 > 本地。 */
export function mergeLibrarySource(
  current: LibrarySource | undefined,
  next: LibrarySource,
): LibrarySource {
  if (!current) {
    return next
  }
  if (current === next) {
    return current
  }
  if (current === 'builtin' || next === 'builtin') {
    return 'builtin'
  }
  if (current === 'project' || next === 'project') {
    return 'project'
  }
  return 'local'
}
