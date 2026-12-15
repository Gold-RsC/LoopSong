import { create } from 'zustand'

export const LIBRARY_MIN_WIDTH = 180
export const LIBRARY_MAX_WIDTH = 420
export const INSPECTOR_MIN_WIDTH = 210
export const INSPECTOR_MAX_WIDTH = 460
export const SCOPE_MIN_HEIGHT = 200
export const SCOPE_MAX_HEIGHT = 560

export const DEFAULT_LIBRARY_WIDTH = 240
export const DEFAULT_INSPECTOR_WIDTH = 272
export const DEFAULT_SCOPE_HEIGHT = 300

/** 拖拽越过最小/最大尺寸多少像素后触发折叠或全屏。 */
export const LAYOUT_DRAG_OVERSCROLL = 48

const LAYOUT_STORAGE_KEY = 'loopsong.layout'

export type LayoutPreset = 'edit' | 'debug' | 'canvas'

export const LAYOUT_PRESETS: Record<
  LayoutPreset,
  Omit<LayoutSnapshot, 'libraryCollapsed' | 'inspectorCollapsed' | 'scopeCollapsed'> & {
    libraryCollapsed: boolean
    inspectorCollapsed: boolean
    scopeCollapsed: boolean
  }
> = {
  edit: {
    libraryWidth: 240,
    inspectorWidth: 272,
    scopeHeight: 300,
    libraryCollapsed: false,
    inspectorCollapsed: false,
    scopeCollapsed: true,
  },
  debug: {
    libraryWidth: 240,
    inspectorWidth: 300,
    scopeHeight: 360,
    libraryCollapsed: true,
    inspectorCollapsed: false,
    scopeCollapsed: false,
  },
  canvas: {
    libraryWidth: 240,
    inspectorWidth: 272,
    scopeHeight: 300,
    libraryCollapsed: true,
    inspectorCollapsed: true,
    scopeCollapsed: true,
  },
}

interface LayoutSnapshot {
  libraryWidth: number
  inspectorWidth: number
  scopeHeight: number
  libraryCollapsed: boolean
  inspectorCollapsed: boolean
  scopeCollapsed: boolean
}

interface LayoutState extends LayoutSnapshot {
  setLibraryWidth: (width: number) => void
  setInspectorWidth: (width: number) => void
  setScopeHeight: (height: number) => void
  setLibraryCollapsed: (collapsed: boolean) => void
  setInspectorCollapsed: (collapsed: boolean) => void
  setScopeCollapsed: (collapsed: boolean) => void
  resetLibraryWidth: () => void
  resetInspectorWidth: () => void
  resetScopeHeight: () => void
  applyLayoutPreset: (preset: LayoutPreset) => void
  resetLayout: () => void
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min
  return Math.min(max, Math.max(min, value))
}

function clampLibraryWidth(value: number): number {
  return Math.round(clamp(value, LIBRARY_MIN_WIDTH, LIBRARY_MAX_WIDTH))
}

function clampInspectorWidth(value: number): number {
  return Math.round(clamp(value, INSPECTOR_MIN_WIDTH, INSPECTOR_MAX_WIDTH))
}

function clampScopeHeight(value: number): number {
  return Math.round(clamp(value, SCOPE_MIN_HEIGHT, SCOPE_MAX_HEIGHT))
}

const DEFAULT_SNAPSHOT: LayoutSnapshot = {
  libraryWidth: DEFAULT_LIBRARY_WIDTH,
  inspectorWidth: DEFAULT_INSPECTOR_WIDTH,
  scopeHeight: DEFAULT_SCOPE_HEIGHT,
  libraryCollapsed: false,
  inspectorCollapsed: false,
  scopeCollapsed: false,
}

function readSnapshot(): LayoutSnapshot {
  if (typeof window === 'undefined') {
    return { ...DEFAULT_SNAPSHOT }
  }
  try {
    const raw = window.localStorage.getItem(LAYOUT_STORAGE_KEY)
    if (!raw) return { ...DEFAULT_SNAPSHOT }
    const parsed = JSON.parse(raw) as Partial<LayoutSnapshot>
    return {
      libraryWidth: clampLibraryWidth(
        typeof parsed.libraryWidth === 'number'
          ? parsed.libraryWidth
          : DEFAULT_SNAPSHOT.libraryWidth,
      ),
      inspectorWidth: clampInspectorWidth(
        typeof parsed.inspectorWidth === 'number'
          ? parsed.inspectorWidth
          : DEFAULT_SNAPSHOT.inspectorWidth,
      ),
      scopeHeight: clampScopeHeight(
        typeof parsed.scopeHeight === 'number' ? parsed.scopeHeight : DEFAULT_SNAPSHOT.scopeHeight,
      ),
      libraryCollapsed: parsed.libraryCollapsed === true,
      inspectorCollapsed: parsed.inspectorCollapsed === true,
      scopeCollapsed: parsed.scopeCollapsed === true,
    }
  } catch {
    return { ...DEFAULT_SNAPSHOT }
  }
}

function persist(state: LayoutSnapshot): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(LAYOUT_STORAGE_KEY, JSON.stringify(state))
  } catch {
    // 忽略隐私模式或配额不足导致的持久化失败
  }
}

function snapshotOf(state: LayoutState): LayoutSnapshot {
  return {
    libraryWidth: state.libraryWidth,
    inspectorWidth: state.inspectorWidth,
    scopeHeight: state.scopeHeight,
    libraryCollapsed: state.libraryCollapsed,
    inspectorCollapsed: state.inspectorCollapsed,
    scopeCollapsed: state.scopeCollapsed,
  }
}

export function detectLayoutPreset(snapshot: {
  libraryCollapsed: boolean
  inspectorCollapsed: boolean
  scopeCollapsed: boolean
}): LayoutPreset | null {
  if (snapshot.libraryCollapsed && snapshot.inspectorCollapsed && snapshot.scopeCollapsed) {
    return 'canvas'
  }
  if (!snapshot.libraryCollapsed && !snapshot.inspectorCollapsed && snapshot.scopeCollapsed) {
    return 'edit'
  }
  if (snapshot.libraryCollapsed && !snapshot.inspectorCollapsed && !snapshot.scopeCollapsed) {
    return 'debug'
  }
  return null
}

export const useLayoutStore = create<LayoutState>()((set, get) => {
  const commit = (patch: Partial<LayoutSnapshot>) => {
    const next = { ...snapshotOf(get()), ...patch }
    set(patch)
    persist(next)
  }

  return {
    ...readSnapshot(),
    setLibraryWidth: (width) => commit({ libraryWidth: clampLibraryWidth(width) }),
    setInspectorWidth: (width) => commit({ inspectorWidth: clampInspectorWidth(width) }),
    setScopeHeight: (height) => commit({ scopeHeight: clampScopeHeight(height) }),
    setLibraryCollapsed: (libraryCollapsed) => commit({ libraryCollapsed }),
    setInspectorCollapsed: (inspectorCollapsed) => commit({ inspectorCollapsed }),
    setScopeCollapsed: (scopeCollapsed) => commit({ scopeCollapsed }),
    resetLibraryWidth: () => commit({ libraryWidth: DEFAULT_LIBRARY_WIDTH }),
    resetInspectorWidth: () => commit({ inspectorWidth: DEFAULT_INSPECTOR_WIDTH }),
    resetScopeHeight: () => commit({ scopeHeight: DEFAULT_SCOPE_HEIGHT }),
    applyLayoutPreset: (preset) => commit({ ...LAYOUT_PRESETS[preset] }),
    resetLayout: () => commit({ ...DEFAULT_SNAPSHOT }),
  }
})
