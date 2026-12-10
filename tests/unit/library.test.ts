import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  loadLocalComponents,
  saveLocalComponents,
  upsertLocalComponent,
} from '../../src/components/library'
import { builtinComponents } from '../../src/components/presets'
import type { ComponentDefinition } from '../../src/schema/project'

const STORAGE_KEY = 'loopsong.component-library.v1'

function createMemoryStorage(): Storage {
  const values = new Map<string, string>()
  return {
    get length() {
      return values.size
    },
    clear: () => values.clear(),
    getItem: (key) => values.get(key) ?? null,
    key: (index) => [...values.keys()][index] ?? null,
    removeItem: (key) => {
      values.delete(key)
    },
    setItem: (key, value) => {
      values.set(key, value)
    },
  }
}

function userComponent(): ComponentDefinition {
  const source = builtinComponents.find((component) => component.id === 'builtin.diansai-pi')
  if (!source) {
    throw new Error('缺少 PI 组件')
  }
  return {
    ...structuredClone(source),
    id: 'comp-user-pi',
    name: '用户的 PI',
    libraryId: 'local',
    libraryName: '本地组件',
  }
}

describe('本地组件库过滤内置组件', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', createMemoryStorage())
  })

  it('加载时清理历史遗留的内置组件副本', () => {
    const builtin = builtinComponents.find((component) => component.id === 'builtin.diansai-pi')
    if (!builtin) {
      throw new Error('缺少 PI 组件')
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify([structuredClone(builtin), userComponent()]))
    const loaded = loadLocalComponents()
    expect(loaded.map((component) => component.id)).toEqual(['comp-user-pi'])
    const persisted = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]') as ComponentDefinition[]
    expect(persisted.map((component) => component.id)).toEqual(['comp-user-pi'])
  })

  it('upsert 与 save 都不写入 builtin. 前缀组件', () => {
    const builtin = builtinComponents.find((component) => component.id === 'builtin.diansai-pi')
    if (!builtin) {
      throw new Error('缺少 PI 组件')
    }
    expect(upsertLocalComponent(structuredClone(builtin))).toEqual([])
    saveLocalComponents([structuredClone(builtin), userComponent()])
    const persisted = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]') as ComponentDefinition[]
    expect(persisted.map((component) => component.id)).toEqual(['comp-user-pi'])
  })
})
