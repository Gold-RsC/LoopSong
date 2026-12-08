import { create } from 'zustand'
import { idleStatus, type EngineStatus, type ScopeFrame } from '../engine/types'
import type { ValidationIssue } from '../schema/validate'

interface EngineState {
  status: EngineStatus
  issues: ValidationIssue[]
  scopeFrames: ScopeFrame[]
  scopePaused: boolean
  setStatus: (status: EngineStatus) => void
  setIssues: (issues: ValidationIssue[]) => void
  setScopeFrames: (frames: ScopeFrame[]) => void
  setScopePaused: (paused: boolean) => void
}

export const useEngineStore = create<EngineState>()((set) => ({
  status: idleStatus(),
  issues: [],
  scopeFrames: [],
  scopePaused: false,

  setStatus: (status) => set({ status }),
  setIssues: (issues) => set({ issues }),
  setScopeFrames: (frames) => set({ scopeFrames: frames }),
  setScopePaused: (scopePaused) => set({ scopePaused }),
}))
