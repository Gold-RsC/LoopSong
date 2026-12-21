import { create } from 'zustand'
import { createId } from '../lib/id'
import type { OrderPolicy } from '../schema/project'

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
  /** 工程设置弹窗内当前选中的执行顺序判定（点击应用前）。 */
  projectSettingsOrderPolicyDraft: OrderPolicy | null
  /** 工程设置弹窗内当前扁平模式勾选状态（点击应用前）。 */
  projectSettingsFlatModeDraft: boolean | null
  /** 系统设置弹窗是否打开。 */
  systemSettingsOpen: boolean
  setProjectSettingsOpen: (open: boolean) => void
  setProjectSettingsOrderPolicyDraft: (policy: OrderPolicy | null) => void
  setProjectSettingsFlatModeDraft: (enabled: boolean | null) => void
  setSystemSettingsOpen: (open: boolean) => void
  pushNotice: (message: string, level?: NoticeLevel) => void
  pushNoticeLines: (messages: string[], level?: NoticeLevel) => void
  dismissNotice: (id: string) => void
}

const NOTICE_LIMIT = 5

export const useUiStore = create<UiState>()((set) => ({
  notices: [],
  projectSettingsOpen: false,
  projectSettingsOrderPolicyDraft: null,
  projectSettingsFlatModeDraft: null,
  systemSettingsOpen: false,

  setProjectSettingsOpen: (open) => {
    if (useUiStore.getState().projectSettingsOpen === open) {
      return
    }
    set({ projectSettingsOpen: open })
  },

  setProjectSettingsOrderPolicyDraft: (policy) => {
    if (useUiStore.getState().projectSettingsOrderPolicyDraft === policy) {
      return
    }
    set({ projectSettingsOrderPolicyDraft: policy })
  },

  setProjectSettingsFlatModeDraft: (enabled) => {
    if (useUiStore.getState().projectSettingsFlatModeDraft === enabled) {
      return
    }
    set({ projectSettingsFlatModeDraft: enabled })
  },

  setSystemSettingsOpen: (open) => {
    if (useUiStore.getState().systemSettingsOpen === open) {
      return
    }
    set({ systemSettingsOpen: open })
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
