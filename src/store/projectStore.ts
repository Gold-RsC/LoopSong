import { current, type Draft } from 'immer'
import { create } from 'zustand'
import { immer } from 'zustand/middleware/immer'
import { getBlockDefinition } from '../blocks/catalog'
import { createId } from '../lib/id'
import {
  createEmptyProject,
  type BlockInstance,
  type Connection,
  type Project,
  type TriggerConfig,
} from '../schema/project'

const HISTORY_LIMIT = 100

export interface ProjectState {
  project: Project
  selectedBlockIds: string[]
  selectedConnectionId: string | null
  pendingConnection: { blockId: string; port: string } | null
  past: Project[]
  future: Project[]
  editing: boolean
  fitViewRequest: number
  addBlock: (type: string, position: { x: number; y: number }) => string | null
  duplicateBlocks: (ids: string[]) => string[]
  removeBlocks: (ids: string[]) => void
  updateBlockPosition: (id: string, position: { x: number; y: number }) => void
  updateBlockName: (id: string, name: string) => void
  updateBlockParams: (id: string, patch: Record<string, unknown>) => void
  updateBlockTrigger: (id: string, patch: Partial<TriggerConfig>) => void
  addConnection: (connection: Connection) => void
  removeConnections: (ids: string[]) => void
  selectBlock: (id: string | null, additive?: boolean) => void
  setBlockSelected: (id: string, selected: boolean) => void
  selectBlocks: (ids: string[]) => void
  selectAllBlocks: () => void
  selectConnection: (id: string | null) => void
  startConnection: (blockId: string, port: string) => void
  cancelConnection: () => void
  beginEdit: () => void
  endEdit: () => void
  undo: () => void
  redo: () => void
  loadProject: (project: Project) => void
  newProject: () => void
  setGlobal: (patch: Partial<Project['global']>) => void
  setMetaName: (name: string) => void
}

function pushHistory(state: Draft<ProjectState>): void {
  if (state.editing) {
    return
  }
  state.past.push(structuredClone(current(state.project)) as Project)
  if (state.past.length > HISTORY_LIMIT) {
    state.past.shift()
  }
  state.future = []
}

function findBlock(state: Draft<ProjectState>, id: string): Draft<BlockInstance> | undefined {
  return state.project.blocks.find((block) => block.id === id)
}

export const useProjectStore = create<ProjectState>()(
  immer((set) => ({
    project: createEmptyProject(),
    selectedBlockIds: [],
    selectedConnectionId: null,
    pendingConnection: null,
    past: [],
    future: [],
    editing: false,
    fitViewRequest: 0,

    addBlock: (type, position) => {
      const definition = getBlockDefinition(type)
      if (!definition) {
        return null
      }
      const id = createId('b')
      set((state) => {
        pushHistory(state)
        const count = state.project.blocks.filter((block) => block.type === type).length + 1
        state.project.blocks.push({
          id,
          type,
          name: `${definition.label} ${count}`,
          position,
          params: structuredClone(definition.defaultParams),
          trigger: { ...definition.defaultTrigger },
        })
        state.selectedBlockIds = [id]
        state.selectedConnectionId = null
      })
      return id
    },

    duplicateBlocks: (ids) => {
      const uniqueIds = [...new Set(ids)]
      const newIds: string[] = []
      if (uniqueIds.length === 0) {
        return newIds
      }
      set((state) => {
        const wanted = new Set(uniqueIds)
        const sources = state.project.blocks.filter((block) => wanted.has(block.id))
        if (sources.length === 0) {
          return
        }
        pushHistory(state)
        const idMap = new Map<string, string>()
        for (const source of sources) {
          const newId = createId('b')
          idMap.set(source.id, newId)
          newIds.push(newId)
          state.project.blocks.push({
            ...structuredClone(current(source)),
            id: newId,
            name: `${source.name} 副本`,
            position: { x: source.position.x + 32, y: source.position.y + 32 },
          })
        }
        for (const connection of state.project.connections) {
          const fromBlock = idMap.get(connection.from.blockId)
          const toBlock = idMap.get(connection.to.blockId)
          if (!fromBlock || !toBlock) {
            continue
          }
          state.project.connections.push({
            ...structuredClone(current(connection)),
            id: createId('c'),
            from: { blockId: fromBlock, port: connection.from.port },
            to: { blockId: toBlock, port: connection.to.port },
          })
        }
        state.selectedBlockIds = newIds
        state.selectedConnectionId = null
      })
      return newIds
    },

    removeBlocks: (ids) => {
      if (ids.length === 0) {
        return
      }
      const removing = new Set(ids)
      set((state) => {
        pushHistory(state)
        const removedConnections = new Set(
          state.project.connections
            .filter(
              (connection) =>
                removing.has(connection.from.blockId) || removing.has(connection.to.blockId),
            )
            .map((connection) => connection.id),
        )
        state.project.blocks = state.project.blocks.filter((block) => !removing.has(block.id))
        state.project.connections = state.project.connections.filter(
          (connection) => !removedConnections.has(connection.id),
        )
        state.selectedBlockIds = state.selectedBlockIds.filter((id) => !removing.has(id))
        if (state.selectedConnectionId && removedConnections.has(state.selectedConnectionId)) {
          state.selectedConnectionId = null
        }
        if (state.pendingConnection && removing.has(state.pendingConnection.blockId)) {
          state.pendingConnection = null
        }
      })
    },

    updateBlockPosition: (id, position) => {
      set((state) => {
        const block = findBlock(state, id)
        if (block) {
          block.position = position
        }
      })
    },

    updateBlockName: (id, name) => {
      set((state) => {
        const block = findBlock(state, id)
        if (!block) {
          return
        }
        pushHistory(state)
        block.name = name
      })
    },

    updateBlockParams: (id, patch) => {
      set((state) => {
        const block = findBlock(state, id)
        if (!block) {
          return
        }
        pushHistory(state)
        block.params = { ...block.params, ...patch }
      })
    },

    updateBlockTrigger: (id, patch) => {
      set((state) => {
        const block = findBlock(state, id)
        if (!block) {
          return
        }
        pushHistory(state)
        block.trigger = { ...block.trigger, ...patch }
      })
    },

    addConnection: (connection) => {
      set((state) => {
        pushHistory(state)
        state.project.connections.push(connection)
        state.selectedConnectionId = connection.id
        state.selectedBlockIds = []
      })
    },

    removeConnections: (ids) => {
      if (ids.length === 0) {
        return
      }
      const removing = new Set(ids)
      set((state) => {
        pushHistory(state)
        state.project.connections = state.project.connections.filter(
          (connection) => !removing.has(connection.id),
        )
        if (state.selectedConnectionId && removing.has(state.selectedConnectionId)) {
          state.selectedConnectionId = null
        }
      })
    },

    selectBlock: (id, additive = false) => {
      set((state) => {
        state.selectedConnectionId = null
        if (!id) {
          state.selectedBlockIds = []
          return
        }
        if (!additive) {
          state.selectedBlockIds = [id]
          return
        }
        state.selectedBlockIds = state.selectedBlockIds.includes(id)
          ? state.selectedBlockIds.filter((candidate) => candidate !== id)
          : [...state.selectedBlockIds, id]
      })
    },

    setBlockSelected: (id, selected) => {
      set((state) => {
        state.selectedConnectionId = null
        if (selected) {
          if (!state.selectedBlockIds.includes(id)) {
            state.selectedBlockIds.push(id)
          }
        } else {
          state.selectedBlockIds = state.selectedBlockIds.filter((candidate) => candidate !== id)
        }
      })
    },

    selectBlocks: (ids) => {
      set((state) => {
        const existing = new Set(state.project.blocks.map((block) => block.id))
        state.selectedBlockIds = [...new Set(ids)].filter((id) => existing.has(id))
        state.selectedConnectionId = null
      })
    },

    selectAllBlocks: () => {
      set((state) => {
        state.selectedBlockIds = state.project.blocks.map((block) => block.id)
        state.selectedConnectionId = null
        state.pendingConnection = null
      })
    },

    selectConnection: (id) => {
      set((state) => {
        state.selectedConnectionId = id
        state.selectedBlockIds = []
        state.pendingConnection = null
      })
    },

    startConnection: (blockId, port) => {
      set((state) => {
        state.pendingConnection = { blockId, port }
      })
    },

    cancelConnection: () => {
      set((state) => {
        state.pendingConnection = null
      })
    },

    beginEdit: () => {
      set((state) => {
        if (state.editing) {
          return
        }
        state.past.push(structuredClone(current(state.project)) as Project)
        if (state.past.length > HISTORY_LIMIT) {
          state.past.shift()
        }
        state.future = []
        state.editing = true
      })
    },

    endEdit: () => {
      set((state) => {
        state.editing = false
      })
    },

    undo: () => {
      set((state) => {
        const previous = state.past.pop()
        if (!previous) {
          return
        }
        state.future.unshift(structuredClone(current(state.project)) as Project)
        if (state.future.length > HISTORY_LIMIT) {
          state.future.pop()
        }
        state.project = previous
        state.editing = false
        state.selectedBlockIds = state.selectedBlockIds.filter((id) =>
          state.project.blocks.some((block) => block.id === id),
        )
        if (
          state.selectedConnectionId &&
          !state.project.connections.some(
            (connection) => connection.id === state.selectedConnectionId,
          )
        ) {
          state.selectedConnectionId = null
        }
        if (
          state.pendingConnection &&
          !state.project.blocks.some((block) => block.id === state.pendingConnection?.blockId)
        ) {
          state.pendingConnection = null
        }
      })
    },

    redo: () => {
      set((state) => {
        const next = state.future.shift()
        if (!next) {
          return
        }
        state.past.push(structuredClone(current(state.project)) as Project)
        if (state.past.length > HISTORY_LIMIT) {
          state.past.shift()
        }
        state.project = next
        state.editing = false
        state.selectedBlockIds = state.selectedBlockIds.filter((id) =>
          state.project.blocks.some((block) => block.id === id),
        )
        if (
          state.selectedConnectionId &&
          !state.project.connections.some(
            (connection) => connection.id === state.selectedConnectionId,
          )
        ) {
          state.selectedConnectionId = null
        }
        if (
          state.pendingConnection &&
          !state.project.blocks.some((block) => block.id === state.pendingConnection?.blockId)
        ) {
          state.pendingConnection = null
        }
      })
    },

    loadProject: (project) => {
      set((state) => {
        state.project = project
        state.selectedBlockIds = []
        state.selectedConnectionId = null
        state.pendingConnection = null
        state.past = []
        state.future = []
        state.editing = false
        state.fitViewRequest += 1
      })
    },

    newProject: () => {
      set((state) => {
        state.project = createEmptyProject()
        state.selectedBlockIds = []
        state.selectedConnectionId = null
        state.pendingConnection = null
        state.past = []
        state.future = []
        state.editing = false
        state.fitViewRequest += 1
      })
    },

    setGlobal: (patch) => {
      set((state) => {
        pushHistory(state)
        state.project.global = { ...state.project.global, ...patch }
      })
    },

    setMetaName: (name) => {
      set((state) => {
        pushHistory(state)
        state.project.meta.name = name
      })
    },
  })),
)

export function getProjectSnapshot(): Project {
  return useProjectStore.getState().project
}
