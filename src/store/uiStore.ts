import { create } from 'zustand'
import { createId } from '../lib/id'

export type NoticeLevel = 'info' | 'warning' | 'error'

export interface Notice {
  id: string
  level: NoticeLevel
  message: string
}

interface UiState {
  notices: Notice[]
  /** 工程设置弹窗是否打开（供新手教程等引导逻辑感知）。 */
  projectSettingsOpen: boolean
  setProjectSettingsOpen: (open: boolean) => void
  pushNotice: (message: string, level?: NoticeLevel) => void
  pushNoticeLines: (messages: string[], level?: NoticeLevel) => void
  dismissNotice: (id: string) => void
}

const NOTICE_LIMIT = 5

export const useUiStore = create<UiState>()((set) => ({
  notices: [],
  projectSettingsOpen: false,

  setProjectSettingsOpen: (open) => {
    if (useUiStore.getState().projectSettingsOpen === open) {
      return
    }
    set({ projectSettingsOpen: open })
  },

  pushNotice: (message, level = 'info') => {
    set((state) => ({
      notices: [...state.notices, { id: createId('notice'), level, message }].slice(-NOTICE_LIMIT),
    }))
  },

  pushNoticeLines: (messages, level = 'error') => {
    if (messages.length === 0) {
      return
    }
    set((state) => ({
      notices: [
        ...state.notices,
        ...messages.map((message) => ({ id: createId('notice'), level, message })),
      ].slice(-NOTICE_LIMIT),
    }))
  },

  dismissNotice: (id) => {
    set((state) => ({ notices: state.notices.filter((notice) => notice.id !== id) }))
  },
}))
