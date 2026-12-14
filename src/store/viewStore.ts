import { create } from 'zustand'

export type EdgeStyle = 'orthogonal' | 'default'

const STORAGE_KEY = 'loopsong.edgeStyle'

function readStoredEdgeStyle(): EdgeStyle {
  if (typeof window === 'undefined') {
    return 'orthogonal'
  }
  const stored = window.localStorage.getItem(STORAGE_KEY)
  return stored === 'default' || stored === 'orthogonal' ? stored : 'orthogonal'
}

function persistEdgeStyle(edgeStyle: EdgeStyle): void {
  if (typeof window !== 'undefined') {
    window.localStorage.setItem(STORAGE_KEY, edgeStyle)
  }
}

interface ViewState {
  edgeStyle: EdgeStyle
  setEdgeStyle: (edgeStyle: EdgeStyle) => void
  toggleEdgeStyle: () => void
}

export const useViewStore = create<ViewState>()((set, get) => ({
  edgeStyle: readStoredEdgeStyle(),
  setEdgeStyle: (edgeStyle) => {
    persistEdgeStyle(edgeStyle)
    set({ edgeStyle })
  },
  toggleEdgeStyle: () => {
    const next: EdgeStyle = get().edgeStyle === 'orthogonal' ? 'default' : 'orthogonal'
    persistEdgeStyle(next)
    set({ edgeStyle: next })
  },
}))
