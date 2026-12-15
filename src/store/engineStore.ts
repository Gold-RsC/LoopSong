import { create } from 'zustand'
import { idleStatus, type EngineStatus, type ScopeFrame } from '../engine/types'
import type { ValidationIssue } from '../schema/validate'

interface EngineState {
  status: EngineStatus
  issues: ValidationIssue[]
  scopeFrames: ScopeFrame[]
  setStatus: (status: EngineStatus) => void
  setIssues: (issues: ValidationIssue[]) => void
  setScopeFrames: (frames: ScopeFrame[]) => void
}

export const useEngineStore = create<EngineState>()((set) => ({
  status: idleStatus(),
  issues: [],
  scopeFrames: [],

  setStatus: (status) => set({ status }),
  setIssues: (issues) => set({ issues }),
  setScopeFrames: (frames) => set({ scopeFrames: frames }),
}))
