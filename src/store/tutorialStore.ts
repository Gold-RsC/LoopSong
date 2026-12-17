import { create } from 'zustand'

interface TutorialState {
  open: boolean
  stepIndex: number
  /** 本次教程会话内已完成的动手任务（跨步骤保留）。 */
  completedTasks: Record<string, boolean>
  openTutorial: () => void
  closeTutorial: () => void
  goToStep: (index: number) => void
  markTaskCompleted: (taskId: string) => void
}

export const useTutorialStore = create<TutorialState>()((set) => ({
  open: false,
  stepIndex: 0,
  completedTasks: {},

  openTutorial: () => {
    set({ open: true, stepIndex: 0, completedTasks: {} })
  },

  closeTutorial: () => {
    set({ open: false })
  },

  goToStep: (index) => {
    set({ stepIndex: Math.max(0, Math.floor(index)) })
  },

  markTaskCompleted: (taskId) => {
    set((state) =>
      state.completedTasks[taskId]
        ? state
        : { completedTasks: { ...state.completedTasks, [taskId]: true } },
    )
  },
}))
