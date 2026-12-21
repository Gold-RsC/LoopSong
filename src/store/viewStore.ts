import { create } from 'zustand'

export type EdgeStyle = 'orthogonal' | 'default'
export type LibraryTab = 'blocks' | 'components' | 'functions'

const EDGE_STYLE_KEY = 'loopsong.edgeStyle'
const SHOW_GRID_KEY = 'loopsong.showGrid'
const SNAP_TO_GRID_KEY = 'loopsong.snapToGrid'
const SHOW_MINIMAP_KEY = 'loopsong.showMiniMap'
const REDUCE_MOTION_KEY = 'loopsong.reduceMotion'
const WARN_BEFORE_UNLOAD_KEY = 'loopsong.warnBeforeUnload'
const AUTO_DRAFT_KEY = 'loopsong.autoDraftEnabled'
const ZOOM_ON_SCROLL_KEY = 'loopsong.zoomOnScroll'
const SHOW_DATA_LAYER_KEY = 'loopsong.showDataLayer'
const SHOW_BOOL_LAYER_KEY = 'loopsong.showBoolLayer'
const SHOW_TRIGGER_LAYER_KEY = 'loopsong.showTriggerLayer'
const SHOW_ORDER_LAYER_KEY = 'loopsong.showOrderLayer'

function readEdgeStyle(): EdgeStyle {
  if (typeof window === 'undefined') {
    return 'orthogonal'
  }
  const stored = window.localStorage.getItem(EDGE_STYLE_KEY)
  return stored === 'default' || stored === 'orthogonal' ? stored : 'orthogonal'
}

function readBool(key: string, fallback: boolean): boolean {
  if (typeof window === 'undefined') {
    return fallback
  }
  const stored = window.localStorage.getItem(key)
  if (stored === 'true') {
    return true
  }
  if (stored === 'false') {
    return false
  }
  return fallback
}

function persist(key: string, value: string): void {
  if (typeof window !== 'undefined') {
    window.localStorage.setItem(key, value)
  }
}

function applyMotion(reduceMotion: boolean): void {
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.motion = reduceMotion ? 'reduced' : 'normal'
  }
}

interface ViewState {
  edgeStyle: EdgeStyle
  showGrid: boolean
  snapToGrid: boolean
  showMiniMap: boolean
  reduceMotion: boolean
  warnBeforeUnload: boolean
  autoDraftEnabled: boolean
  zoomOnScroll: boolean
  showDataLayer: boolean
  showBoolLayer: boolean
  showTriggerLayer: boolean
  showOrderLayer: boolean
  libraryTab: LibraryTab
  libraryGroupExpanded: Record<string, boolean>
  setEdgeStyle: (edgeStyle: EdgeStyle) => void
  toggleEdgeStyle: () => void
  setShowGrid: (showGrid: boolean) => void
  setSnapToGrid: (snapToGrid: boolean) => void
  setShowMiniMap: (showMiniMap: boolean) => void
  setReduceMotion: (reduceMotion: boolean) => void
  setWarnBeforeUnload: (warnBeforeUnload: boolean) => void
  setAutoDraftEnabled: (autoDraftEnabled: boolean) => void
  setZoomOnScroll: (zoomOnScroll: boolean) => void
  toggleDataLayer: () => void
  toggleBoolLayer: () => void
  toggleTriggerLayer: () => void
  toggleOrderLayer: () => void
  setLibraryTab: (tab: LibraryTab) => void
  setLibraryGroupExpanded: (groupId: string, expanded: boolean) => void
}

const initialReduceMotion = readBool(REDUCE_MOTION_KEY, false)
applyMotion(initialReduceMotion)

export const useViewStore = create<ViewState>()((set, get) => ({
  edgeStyle: readEdgeStyle(),
  showGrid: readBool(SHOW_GRID_KEY, true),
  snapToGrid: readBool(SNAP_TO_GRID_KEY, true),
  showMiniMap: readBool(SHOW_MINIMAP_KEY, true),
  reduceMotion: initialReduceMotion,
  warnBeforeUnload: readBool(WARN_BEFORE_UNLOAD_KEY, true),
  autoDraftEnabled: readBool(AUTO_DRAFT_KEY, true),
  zoomOnScroll: readBool(ZOOM_ON_SCROLL_KEY, true),
  showDataLayer: readBool(SHOW_DATA_LAYER_KEY, true),
  showBoolLayer: readBool(SHOW_BOOL_LAYER_KEY, true),
  showTriggerLayer: readBool(SHOW_TRIGGER_LAYER_KEY, true),
  showOrderLayer: readBool(SHOW_ORDER_LAYER_KEY, true),
  libraryTab: 'blocks',
  libraryGroupExpanded: {},
  setEdgeStyle: (edgeStyle) => {
    persist(EDGE_STYLE_KEY, edgeStyle)
    set({ edgeStyle })
  },
  toggleEdgeStyle: () => {
    const next: EdgeStyle = get().edgeStyle === 'orthogonal' ? 'default' : 'orthogonal'
    persist(EDGE_STYLE_KEY, next)
    set({ edgeStyle: next })
  },
  setShowGrid: (showGrid) => {
    persist(SHOW_GRID_KEY, String(showGrid))
    set({ showGrid })
  },
  setSnapToGrid: (snapToGrid) => {
    persist(SNAP_TO_GRID_KEY, String(snapToGrid))
    set({ snapToGrid })
  },
  setShowMiniMap: (showMiniMap) => {
    persist(SHOW_MINIMAP_KEY, String(showMiniMap))
    set({ showMiniMap })
  },
  setReduceMotion: (reduceMotion) => {
    persist(REDUCE_MOTION_KEY, String(reduceMotion))
    applyMotion(reduceMotion)
    set({ reduceMotion })
  },
  setWarnBeforeUnload: (warnBeforeUnload) => {
    persist(WARN_BEFORE_UNLOAD_KEY, String(warnBeforeUnload))
    set({ warnBeforeUnload })
  },
  setAutoDraftEnabled: (autoDraftEnabled) => {
    persist(AUTO_DRAFT_KEY, String(autoDraftEnabled))
    set({ autoDraftEnabled })
  },
  setZoomOnScroll: (zoomOnScroll) => {
    persist(ZOOM_ON_SCROLL_KEY, String(zoomOnScroll))
    set({ zoomOnScroll })
  },
  toggleDataLayer: () => {
    const next = !get().showDataLayer
    persist(SHOW_DATA_LAYER_KEY, String(next))
    set({ showDataLayer: next })
  },
  toggleBoolLayer: () => {
    const next = !get().showBoolLayer
    persist(SHOW_BOOL_LAYER_KEY, String(next))
    set({ showBoolLayer: next })
  },
  toggleTriggerLayer: () => {
    const next = !get().showTriggerLayer
    persist(SHOW_TRIGGER_LAYER_KEY, String(next))
    set({ showTriggerLayer: next })
  },
  toggleOrderLayer: () => {
    const next = !get().showOrderLayer
    persist(SHOW_ORDER_LAYER_KEY, String(next))
    set({ showOrderLayer: next })
  },
  setLibraryTab: (libraryTab) => {
    set({ libraryTab })
  },
  setLibraryGroupExpanded: (groupId, expanded) => {
    set((state) => ({
      libraryGroupExpanded: {
        ...state.libraryGroupExpanded,
        [groupId]: expanded,
      },
    }))
  },
}))
