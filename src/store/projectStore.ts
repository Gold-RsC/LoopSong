import { current, type Draft } from 'immer'
import { create } from 'zustand'
import { immer } from 'zustand/middleware/immer'
import {
  getBlockDefinition,
  isForcedConstexprType,
  migrateLegacyInputParams,
  PROBE_BLOCK_TYPE,
} from '../blocks/catalog'
import { builtinComponents } from '../components/presets'
import { computeAutoLayout } from '../layout/autoLayout'
import { createId, semanticBaseFromId, toSnakeCaseId, uniqueSemanticId } from '../lib/id'
import {
  createEmptyProject,
  isFlatModeEnabled,
  type BlockInstance,
  type ComponentDefinition,
  type ComponentParam,
  type ComponentPort,
  type Connection,
  type FunctionModuleDefinition,
  type OrderEdge,
  type OrderPolicy,
  type Project,
} from '../schema/project'
import {
  COMPONENT_BLOCK_TYPE,
  COMPONENT_INPUT_TYPE,
  COMPONENT_OUTPUT_TYPE,
  COMPONENT_PARAM_TYPE,
  collectComponentDependencies,
  componentDefaultParams,
} from '../components/definitions'
import { hydrateBuiltinProject } from '../components/hydrate'
import {
  FUNCTION_CALL_BLOCK_TYPE,
  defaultGetterOutputs,
  moduleGetter,
  resolveFunctionCall,
} from '../functions/functionCall'
import { COMPONENT_TRIGGER_PORT_ID } from '../schema/ports'
import { loadLocalComponents } from '../components/library'
import {
  FUNCTION_BLOCK_TYPE,
  functionDefaultParams,
  getFunctionDefinitionFromBlock,
} from '../functions/definitions'
import type { FunctionDefinition } from '../functions/types'

const HISTORY_LIMIT = 100

function componentBlockBase(componentId: unknown): string {
  if (typeof componentId !== 'string' || componentId.trim() === '') {
    return 'component_block'
  }
  const raw = componentId.startsWith('builtin.')
    ? componentId.slice('builtin.'.length)
    : componentId
  const stem = raw.replace(/_\d+$/, '')
  if (/^[a-z][a-z0-9_]*$/.test(stem) && !/^component_\d+$/.test(stem)) {
    return stem
  }
  const slug = toSnakeCaseId(raw)
  return slug && !/^component_\d+$/.test(slug) ? slug : 'component_block'
}

function blockIdBase(block: BlockInstance): string {
  if (block.type === COMPONENT_BLOCK_TYPE) {
    return componentBlockBase(block.params.componentId)
  }
  if (block.type === FUNCTION_CALL_BLOCK_TYPE) {
    const moduleId = typeof block.params.moduleId === 'string' ? block.params.moduleId : ''
    const method = typeof block.params.method === 'string' ? block.params.method : ''
    const moduleRaw = moduleId.startsWith('builtin.module.')
      ? moduleId.slice('builtin.module.'.length)
      : moduleId
    const moduleSlug = toSnakeCaseId(moduleRaw) || 'function'
    const methodSlug = toSnakeCaseId(method) || 'call'
    return `${moduleSlug}_${methodSlug}`
  }
  if (block.type === FUNCTION_BLOCK_TYPE) {
    return 'function'
  }
  if (block.type === PROBE_BLOCK_TYPE) {
    return 'probe'
  }
  return toSnakeCaseId(block.type) || 'block'
}

export interface ProjectState {
  project: Project
  selectedBlockIds: string[]
  selectedConnectionId: string | null
  selectedOrderEdgeId: string | null
  pendingConnection: { blockId: string; port: string } | null
  past: Project[]
  future: Project[]
  editing: boolean
  fitViewRequest: number
  requestFitView: () => void
  editStack: string[]
  addBlock: (type: string, position: { x: number; y: number }) => string | null
  duplicateBlocks: (ids: string[]) => string[]
  removeBlocks: (ids: string[]) => void
  updateBlockPosition: (id: string, position: { x: number; y: number }) => void
  updateBlockInputValue: (id: string, portId: string, value: number | null) => void
  autoLayout: () => void
  /** 从组件内部到最外层全体递归自动布局（扁平模式下的全体布局）。 */
  autoLayoutAll: () => void
  updateBlockName: (id: string, name: string) => void
  updateBlockParams: (id: string, patch: Record<string, unknown>) => void
  updateBlockConstexpr: (id: string, enabled: boolean) => void
  addConnection: (connection: Connection) => void
  removeConnections: (ids: string[]) => void
  selectBlock: (id: string | null, additive?: boolean) => void
  setBlockSelected: (id: string, selected: boolean) => void
  selectBlocks: (ids: string[]) => void
  selectAllBlocks: () => void
  selectConnection: (id: string | null) => void
  selectOrderEdge: (id: string | null) => void
  addOrderEdge: (fromBlockId: string, toBlockId: string) => string | null
  removeOrderEdges: (ids: string[]) => void
  startConnection: (blockId: string, port: string) => void
  cancelConnection: () => void
  beginEdit: () => void
  endEdit: () => void
  undo: () => void
  redo: () => void
  loadProject: (project: Project) => void
  newProject: () => void
  setGlobal: (patch: Partial<Project['global']>) => void
  setFlatMode: (enabled: boolean) => void
  setOrderPolicy: (policy: OrderPolicy) => void
  setMetaName: (name: string) => void
  markProjectSaved: (updatedAt: string) => void
  enterComponent: (componentId: string) => void
  exitComponent: () => void
  exitComponentEditor: () => void
  upsertComponentDefinition: (component: ComponentDefinition) => void
  removeComponentDefinition: (id: string) => { removed: boolean; reason?: 'used' | 'missing' }
  addComponentInstance: (
    componentId: string,
    position: { x: number; y: number },
    definition?: ComponentDefinition,
  ) => string | null
  addFunctionInstance: (
    functionId: string,
    position: { x: number; y: number },
    definition: FunctionDefinition,
  ) => string | null
  syncFunctionDefinition: (definition: FunctionDefinition) => number
  addFunctionCallInstance: (
    module: FunctionModuleDefinition,
    methodName: string,
    position: { x: number; y: number },
  ) => string | null
  syncFunctionModule: (module: FunctionModuleDefinition) => number
  /** getter 调用节点选择输出字段；取消已连接字段时自动断开其输出连线。 */
  updateGetterOutputs: (id: string, outputs: string[]) => void
  updateFunctionInstanceInitArg: (
    moduleId: string,
    instanceId: string,
    paramId: string,
    value: unknown,
  ) => void
  createEmptyComponent: (position: { x: number; y: number }) => string | null
  createComponentFromSelection: () =>
    { ok: true; componentId: string } | { ok: false; error: string }
  updateComponentMeta: (
    id: string,
    patch: Partial<Pick<ComponentDefinition, 'name' | 'description'>>,
  ) => void
  addComponentPort: (componentId: string, direction: 'input' | 'output') => string | null
  removeComponentPort: (componentId: string, direction: 'input' | 'output', portId: string) => void
  updateComponentPort: (
    componentId: string,
    direction: 'input' | 'output',
    portId: string,
    patch: Partial<ComponentPort>,
  ) => void
  addComponentParam: (componentId: string) => string | null
  removeComponentParam: (componentId: string, paramId: string) => void
  updateComponentParam: (
    componentId: string,
    paramId: string,
    patch: Partial<ComponentParam>,
  ) => void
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

function cloneComponentWithMigration(component: ComponentDefinition): ComponentDefinition {
  const copy = structuredClone(component)
  for (const block of copy.blocks) {
    migrateLegacyInputParams(block)
  }
  return copy
}

/** 组件实例可能嵌套其他组件；把缺失的依赖定义一并放入工程。 */
function ensureComponentDependencies(
  state: Draft<ProjectState>,
  component: ComponentDefinition,
): void {
  const known = [
    component,
    ...builtinComponents,
    ...loadLocalComponents(),
    ...state.project.components,
  ]
  for (const dependency of collectComponentDependencies(component, known)) {
    if (!state.project.components.some((entry) => entry.id === dependency.id)) {
      state.project.components.push(cloneComponentWithMigration(dependency))
    }
  }
}

function currentGraph(state: Draft<ProjectState>): {
  blocks: Draft<BlockInstance>[]
  connections: Draft<Connection>[]
  orderEdges?: Draft<OrderEdge>[]
} {
  const componentId = state.editStack[state.editStack.length - 1]
  const component = componentId
    ? state.project.components.find((candidate) => candidate.id === componentId)
    : undefined
  return component ?? state.project
}

export interface CurrentGraph {
  blocks: BlockInstance[]
  connections: Connection[]
  orderEdges: OrderEdge[]
  component: ComponentDefinition | null
}

export function currentGraphOf(project: Project, editStack: string[]): CurrentGraph {
  const componentId = editStack[editStack.length - 1]
  const component = componentId
    ? project.components.find((candidate) => candidate.id === componentId)
    : undefined
  if (component) {
    return {
      blocks: component.blocks,
      connections: component.connections,
      orderEdges: component.orderEdges ?? [],
      component,
    }
  }
  return {
    blocks: project.blocks,
    connections: project.connections,
    orderEdges: project.orderEdges ?? [],
    component: null,
  }
}

interface GraphDraft {
  blocks: Draft<BlockInstance>[]
  connections: Draft<Connection>[]
  orderEdges?: Draft<OrderEdge>[]
  component?: Draft<ComponentDefinition>
}

function splitScopedId(id: string): { scope: string[]; localId: string } {
  const parts = id.split('::')
  return { scope: parts.slice(0, -1), localId: parts[parts.length - 1] }
}

function scopeKeyOf(scope: string[]): string {
  return scope.join('::')
}

function resolveScopedGraphDraft(
  state: Draft<ProjectState>,
  scope: string[],
): GraphDraft | undefined {
  if (scope.length === 0) {
    return currentGraph(state)
  }
  let graph: GraphDraft = currentGraph(state)
  for (const segment of scope) {
    const instance = graph.blocks.find((block) => block.id === segment)
    if (!instance || instance.type !== COMPONENT_BLOCK_TYPE) {
      return undefined
    }
    const componentId =
      typeof instance.params.componentId === 'string' ? instance.params.componentId : ''
    const component = state.project.components.find((entry) => entry.id === componentId)
    if (!component) {
      return undefined
    }
    graph = component
  }
  return graph
}

function findBlock(state: Draft<ProjectState>, id: string): Draft<BlockInstance> | undefined {
  const { scope, localId } = splitScopedId(id)
  const graph = resolveScopedGraphDraft(state, scope)
  return graph?.blocks.find((block) => block.id === localId)
}

interface GraphLike {
  blocks: BlockInstance[]
  connections: Connection[]
  orderEdges?: OrderEdge[]
}

function allGraphs(project: Project): GraphLike[] {
  return [project, ...project.components]
}

export const useProjectStore = create<ProjectState>()(
  immer((set) => ({
    project: createEmptyProject(),
    selectedBlockIds: [],
    selectedConnectionId: null,
    selectedOrderEdgeId: null,
    pendingConnection: null,
    past: [],
    future: [],
    editing: false,
    fitViewRequest: 0,
    requestFitView: () => {
      set((state) => {
        state.fitViewRequest += 1
      })
    },
    editStack: [],

    addBlock: (type, position) => {
      const definition = getBlockDefinition(type)
      if (!definition) {
        return null
      }
      let id: string | null = null
      set((state) => {
        pushHistory(state)
        const graph = currentGraph(state)
        const existing = new Set(graph.blocks.map((block) => block.id))
        const newId = uniqueSemanticId(toSnakeCaseId(type) || 'block', existing)
        id = newId
        const count = graph.blocks.filter((block) => block.type === type).length + 1
        const block: BlockInstance = {
          id: newId,
          type,
          name: `${definition.label} ${count}`,
          position,
          params: structuredClone(definition.defaultParams),
          ...(isForcedConstexprType(type) ? { constexpr: true } : {}),
        }
        migrateLegacyInputParams(block)
        graph.blocks.push(block)
        state.selectedBlockIds = [newId]
        state.selectedConnectionId = null
        state.selectedOrderEdgeId = null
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
        const graph = currentGraph(state)
        const sources = graph.blocks.filter((block) => wanted.has(block.id))
        if (sources.length === 0) {
          return
        }
        pushHistory(state)
        const existing = new Set(graph.blocks.map((block) => block.id))
        const idMap = new Map<string, string>()
        for (const source of sources) {
          const base = semanticBaseFromId(source.id, blockIdBase(source))
          const newId = uniqueSemanticId(base, existing)
          existing.add(newId)
          idMap.set(source.id, newId)
          newIds.push(newId)
          graph.blocks.push({
            ...structuredClone(current(source)),
            id: newId,
            name: `${source.name} 副本`,
            position: { x: source.position.x + 32, y: source.position.y + 32 },
          })
        }
        for (const connection of graph.connections) {
          const fromBlock = idMap.get(connection.from.blockId)
          const toBlock = idMap.get(connection.to.blockId)
          if (!fromBlock || !toBlock) {
            continue
          }
          graph.connections.push({
            ...structuredClone(current(connection)),
            id: createId('c'),
            from: { blockId: fromBlock, port: connection.from.port },
            to: { blockId: toBlock, port: connection.to.port },
          })
        }
        const copiedOrderEdges: OrderEdge[] = []
        for (const orderEdge of graph.orderEdges ?? []) {
          const fromBlock = idMap.get(orderEdge.from)
          const toBlock = idMap.get(orderEdge.to)
          if (!fromBlock || !toBlock) {
            continue
          }
          copiedOrderEdges.push({
            id: createId('ord'),
            from: fromBlock,
            to: toBlock,
          })
        }
        if (copiedOrderEdges.length > 0) {
          if (!graph.orderEdges) {
            graph.orderEdges = []
          }
          graph.orderEdges.push(...copiedOrderEdges)
        }
        state.selectedBlockIds = newIds
        state.selectedConnectionId = null
        state.selectedOrderEdgeId = null
      })
      return newIds
    },

    removeBlocks: (ids) => {
      if (ids.length === 0) {
        return
      }
      set((state) => {
        pushHistory(state)
        const groups = new Map<string, { scope: string[]; localIds: Set<string> }>()
        for (const id of ids) {
          const { scope, localId } = splitScopedId(id)
          const key = scopeKeyOf(scope)
          const group = groups.get(key) ?? { scope, localIds: new Set<string>() }
          group.localIds.add(localId)
          groups.set(key, group)
        }
        for (const [key, group] of groups) {
          const graph = resolveScopedGraphDraft(state, group.scope)
          if (!graph) {
            continue
          }
          const removing = group.localIds
          const removedConnectionIds = new Set(
            graph.connections
              .filter(
                (connection) =>
                  removing.has(connection.from.blockId) || removing.has(connection.to.blockId),
              )
              .map((connection) => connection.id),
          )
          graph.blocks = graph.blocks.filter((block) => !removing.has(block.id))
          graph.connections = graph.connections.filter(
            (connection) => !removedConnectionIds.has(connection.id),
          )
          const removedOrderEdgeIds = new Set(
            (graph.orderEdges ?? [])
              .filter((edge) => removing.has(edge.from) || removing.has(edge.to))
              .map((edge) => edge.id),
          )
          if (graph.orderEdges) {
            graph.orderEdges = graph.orderEdges.filter(
              (edge) => !removing.has(edge.from) && !removing.has(edge.to),
            )
          }
          if (state.selectedOrderEdgeId) {
            const parsed = splitScopedId(state.selectedOrderEdgeId)
            if (scopeKeyOf(parsed.scope) === key && removedOrderEdgeIds.has(parsed.localId)) {
              state.selectedOrderEdgeId = null
            }
          }
          const matchesGroup = (scopedId: string): boolean => {
            const parsed = splitScopedId(scopedId)
            return scopeKeyOf(parsed.scope) === key && removing.has(parsed.localId)
          }
          state.selectedBlockIds = state.selectedBlockIds.filter((id) => !matchesGroup(id))
          if (state.selectedConnectionId) {
            const parsed = splitScopedId(state.selectedConnectionId)
            if (scopeKeyOf(parsed.scope) === key && removedConnectionIds.has(parsed.localId)) {
              state.selectedConnectionId = null
            }
          }
          if (state.pendingConnection) {
            const parsed = splitScopedId(state.pendingConnection.blockId)
            if (scopeKeyOf(parsed.scope) === key && removing.has(parsed.localId)) {
              state.pendingConnection = null
            }
          }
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

    updateBlockInputValue: (id, portId, value) => {
      set((state) => {
        const block = findBlock(state, id)
        if (!block) {
          return
        }
        pushHistory(state)
        if (value === null || !Number.isFinite(value)) {
          if (!block.inputValues) {
            return
          }
          delete block.inputValues[portId]
          if (Object.keys(block.inputValues).length === 0) {
            delete block.inputValues
          }
          return
        }
        block.inputValues = { ...(block.inputValues ?? {}), [portId]: value }
      })
    },

    autoLayout: () => {
      set((state) => {
        const layoutBlocks = (blocks: Draft<BlockInstance>[], connections: Draft<Connection>[]) => {
          const positions = computeAutoLayout(
            blocks,
            connections,
            state.project.components,
            state.project.functionModules ?? [],
            { flatMode: isFlatModeEnabled(state.project) },
          )
          for (const block of blocks) {
            const position = positions.get(block.id)
            if (position) {
              block.position = position
            }
          }
        }
        // 选中单个组件实例时只排布该组件定义内部，不移动当前画布的其他节点。
        if (state.selectedBlockIds.length === 1) {
          const selected = splitScopedId(state.selectedBlockIds[0])
          const graph = resolveScopedGraphDraft(state, selected.scope)
          const selectedBlock = graph?.blocks.find((block) => block.id === selected.localId)
          if (selectedBlock?.type === COMPONENT_BLOCK_TYPE) {
            const componentId =
              typeof selectedBlock.params.componentId === 'string'
                ? selectedBlock.params.componentId
                : ''
            const component = state.project.components.find((entry) => entry.id === componentId)
            if (component) {
              if (component.blocks.length === 0) {
                return
              }
              pushHistory(state)
              layoutBlocks(component.blocks, component.connections)
              state.fitViewRequest += 1
              return
            }
          }
        }
        const graph = currentGraph(state)
        if (graph.blocks.length === 0) {
          return
        }
        pushHistory(state)
        layoutBlocks(graph.blocks, graph.connections)
        state.fitViewRequest += 1
      })
    },

    autoLayoutAll: () => {
      set((state) => {
        const layoutBlocks = (blocks: Draft<BlockInstance>[], connections: Draft<Connection>[]) => {
          const positions = computeAutoLayout(
            blocks,
            connections,
            state.project.components,
            state.project.functionModules ?? [],
            { flatMode: isFlatModeEnabled(state.project) },
          )
          for (const block of blocks) {
            const position = positions.get(block.id)
            if (position) {
              block.position = position
            }
          }
        }
        const componentById = new Map(
          state.project.components.map((component) => [component.id, component]),
        )
        const laidOut = new Set<string>()
        const layoutComponent = (componentId: string, stack: Set<string>): void => {
          if (laidOut.has(componentId) || stack.has(componentId)) {
            return
          }
          const component = componentById.get(componentId)
          if (!component) {
            return
          }
          stack.add(componentId)
          for (const block of component.blocks) {
            if (
              block.type === COMPONENT_BLOCK_TYPE &&
              typeof block.params.componentId === 'string'
            ) {
              layoutComponent(block.params.componentId, stack)
            }
          }
          if (component.blocks.length > 0) {
            layoutBlocks(component.blocks, component.connections)
          }
          stack.delete(componentId)
          laidOut.add(componentId)
        }
        const customComponents = state.project.components.filter(
          (component) => !component.id.startsWith('builtin.'),
        )
        const hasWork =
          state.project.blocks.length > 0 ||
          customComponents.some((component) => component.blocks.length > 0)
        if (!hasWork) {
          return
        }
        pushHistory(state)
        // 先自底向上排布各组件内部，再排布最外层顶层画布；扁平框尺寸随内部布局更新。
        for (const component of customComponents) {
          layoutComponent(component.id, new Set())
        }
        if (state.project.blocks.length > 0) {
          layoutBlocks(state.project.blocks, state.project.connections)
        }
        state.fitViewRequest += 1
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

    updateBlockConstexpr: (id, enabled) => {
      set((state) => {
        const block = findBlock(state, id)
        if (!block || (block.constexpr === true) === enabled) {
          return
        }
        // 常量源固定为 constexpr，禁止关闭。
        if (isForcedConstexprType(block.type) && !enabled) {
          return
        }
        pushHistory(state)
        if (enabled) {
          block.constexpr = true
        } else {
          delete block.constexpr
        }
      })
    },

    addConnection: (connection) => {
      set((state) => {
        const source = splitScopedId(connection.from.blockId)
        const target = splitScopedId(connection.to.blockId)
        const sourceScope = scopeKeyOf(source.scope)
        const targetScope = scopeKeyOf(target.scope)
        if (sourceScope !== targetScope) {
          return
        }
        const graph = resolveScopedGraphDraft(state, source.scope)
        if (!graph) {
          return
        }
        pushHistory(state)
        const localConnection: Connection = {
          ...connection,
          from: { blockId: source.localId, port: connection.from.port },
          to: { blockId: target.localId, port: connection.to.port },
        }
        graph.connections.push(localConnection)
        state.selectedConnectionId = sourceScope
          ? `${sourceScope}::${connection.id}`
          : connection.id
        state.selectedBlockIds = []
      })
    },

    removeConnections: (ids) => {
      if (ids.length === 0) {
        return
      }
      set((state) => {
        pushHistory(state)
        const groups = new Map<string, { scope: string[]; localIds: Set<string> }>()
        for (const id of ids) {
          const { scope, localId } = splitScopedId(id)
          const key = scopeKeyOf(scope)
          const group = groups.get(key) ?? { scope, localIds: new Set<string>() }
          group.localIds.add(localId)
          groups.set(key, group)
        }
        for (const [key, group] of groups) {
          const graph = resolveScopedGraphDraft(state, group.scope)
          if (!graph) {
            continue
          }
          const removing = new Set(group.localIds)
          const removedTriggerTargets: string[] = []
          let remaining = graph.connections.filter((connection) => {
            if (!removing.has(connection.id)) {
              return true
            }
            if (connection.to.port === COMPONENT_TRIGGER_PORT_ID) {
              removedTriggerTargets.push(connection.to.blockId)
            }
            return false
          })
          // 断开 __trigger 后节点回到根作用域，其 __done 已不存在：自动清理下游连线；
          // 若清理使下游也失去触发来源，继续连锁清理其 __done 下游。
          const queue = [...removedTriggerTargets]
          const processed = new Set<string>()
          while (queue.length > 0) {
            const owner = queue.shift() as string
            if (processed.has(owner)) {
              continue
            }
            processed.add(owner)
            if (
              remaining.some(
                (connection) =>
                  connection.to.blockId === owner &&
                  connection.to.port === COMPONENT_TRIGGER_PORT_ID,
              )
            ) {
              continue
            }
            const next: typeof remaining = []
            for (const connection of remaining) {
              if (connection.from.blockId === owner && connection.from.port === '__done') {
                removing.add(connection.id)
                if (connection.to.port === COMPONENT_TRIGGER_PORT_ID) {
                  queue.push(connection.to.blockId)
                }
              } else {
                next.push(connection)
              }
            }
            remaining = next
          }
          graph.connections = remaining
          if (state.selectedConnectionId) {
            const parsed = splitScopedId(state.selectedConnectionId)
            if (scopeKeyOf(parsed.scope) === key && removing.has(parsed.localId)) {
              state.selectedConnectionId = null
              state.selectedOrderEdgeId = null
            }
          }
        }
      })
    },

    selectBlock: (id, additive = false) => {
      set((state) => {
        state.selectedConnectionId = null
        state.selectedOrderEdgeId = null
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
        state.selectedOrderEdgeId = null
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
        const existing = new Set(currentGraph(state).blocks.map((block) => block.id))
        state.selectedBlockIds = [...new Set(ids)].filter((id) => existing.has(id))
        state.selectedConnectionId = null
        state.selectedOrderEdgeId = null
      })
    },

    selectAllBlocks: () => {
      set((state) => {
        state.selectedBlockIds = currentGraph(state).blocks.map((block) => block.id)
        state.selectedConnectionId = null
        state.selectedOrderEdgeId = null
        state.pendingConnection = null
      })
    },

    selectConnection: (id) => {
      set((state) => {
        state.selectedConnectionId = id
        state.selectedOrderEdgeId = null
        state.selectedBlockIds = []
        state.pendingConnection = null
      })
    },

    selectOrderEdge: (id) => {
      set((state) => {
        state.selectedOrderEdgeId = id
        state.selectedConnectionId = null
        state.selectedBlockIds = []
        state.pendingConnection = null
      })
    },

    addOrderEdge: (fromBlockId, toBlockId) => {
      let created: string | null = null
      set((state) => {
        const from = splitScopedId(fromBlockId)
        const to = splitScopedId(toBlockId)
        const fromScope = scopeKeyOf(from.scope)
        const toScope = scopeKeyOf(to.scope)
        if (fromScope !== toScope || from.localId === to.localId) {
          return
        }
        const graph = resolveScopedGraphDraft(state, from.scope)
        if (!graph) {
          return
        }
        const existing = graph.orderEdges ?? []
        if (
          existing.some((edge) => edge.from === from.localId && edge.to === to.localId)
        ) {
          return
        }
        pushHistory(state)
        const edgeId = createId('ord')
        if (!graph.orderEdges) {
          graph.orderEdges = []
        }
        graph.orderEdges.push({ id: edgeId, from: from.localId, to: to.localId })
        created = fromScope ? `${fromScope}::${edgeId}` : edgeId
        state.selectedOrderEdgeId = created
        state.selectedConnectionId = null
        state.selectedBlockIds = []
        state.pendingConnection = null
      })
      return created
    },

    removeOrderEdges: (ids) => {
      if (ids.length === 0) {
        return
      }
      set((state) => {
        pushHistory(state)
        const groups = new Map<string, { scope: string[]; localIds: Set<string> }>()
        for (const id of ids) {
          const { scope, localId } = splitScopedId(id)
          const key = scopeKeyOf(scope)
          const group = groups.get(key) ?? { scope, localIds: new Set<string>() }
          group.localIds.add(localId)
          groups.set(key, group)
        }
        for (const [key, group] of groups) {
          const graph = resolveScopedGraphDraft(state, group.scope)
          if (!graph || !graph.orderEdges) {
            continue
          }
          graph.orderEdges = graph.orderEdges.filter(
            (edge) => !group.localIds.has(edge.id),
          )
          if (
            state.selectedOrderEdgeId &&
            scopeKeyOf(splitScopedId(state.selectedOrderEdgeId).scope) === key &&
            group.localIds.has(splitScopedId(state.selectedOrderEdgeId).localId)
          ) {
            state.selectedOrderEdgeId = null
          }
        }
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
        const graph = currentGraph(state)
        state.selectedBlockIds = state.selectedBlockIds.filter((id) =>
          graph.blocks.some((block) => block.id === id),
        )
        if (
          state.selectedConnectionId &&
          !graph.connections.some((connection) => connection.id === state.selectedConnectionId)
        ) {
          state.selectedConnectionId = null
          state.selectedOrderEdgeId = null
        }
        if (
          state.pendingConnection &&
          !graph.blocks.some((block) => block.id === state.pendingConnection?.blockId)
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
        const graph = currentGraph(state)
        state.selectedBlockIds = state.selectedBlockIds.filter((id) =>
          graph.blocks.some((block) => block.id === id),
        )
        if (
          state.selectedConnectionId &&
          !graph.connections.some((connection) => connection.id === state.selectedConnectionId)
        ) {
          state.selectedConnectionId = null
          state.selectedOrderEdgeId = null
        }
        if (
          state.pendingConnection &&
          !graph.blocks.some((block) => block.id === state.pendingConnection?.blockId)
        ) {
          state.pendingConnection = null
        }
      })
    },

    loadProject: (project) => {
      const hydrated = hydrateBuiltinProject(project)
      set((state) => {
        state.project = hydrated
        state.selectedBlockIds = []
        state.selectedConnectionId = null
        state.selectedOrderEdgeId = null
        state.pendingConnection = null
        state.past = []
        state.future = []
        state.editing = false
        state.editStack = []
        state.fitViewRequest += 1
      })
    },

    newProject: () => {
      set((state) => {
        state.project = createEmptyProject()
        state.selectedBlockIds = []
        state.selectedConnectionId = null
        state.selectedOrderEdgeId = null
        state.pendingConnection = null
        state.past = []
        state.future = []
        state.editing = false
        state.editStack = []
        state.fitViewRequest += 1
      })
    },

    enterComponent: (componentId) => {
      set((state) => {
        let component = state.project.components.find((entry) => entry.id === componentId)
        if (!component) {
          return
        }
        if (component.id.startsWith('builtin.') && component.blocks.length === 0) {
          const builtin = builtinComponents.find((entry) => entry.id === componentId)
          if (builtin) {
            pushHistory(state)
            component = cloneComponentWithMigration(builtin)
            const index = state.project.components.findIndex((entry) => entry.id === componentId)
            if (index >= 0) {
              state.project.components[index] = component
            }
            ensureComponentDependencies(state, component)
          }
        }
        state.editStack.push(componentId)
        state.selectedBlockIds = []
        state.selectedConnectionId = null
        state.selectedOrderEdgeId = null
        state.pendingConnection = null
        state.fitViewRequest += 1
      })
    },

    exitComponent: () => {
      set((state) => {
        if (state.editStack.length === 0) {
          return
        }
        state.editStack.pop()
        state.selectedBlockIds = []
        state.selectedConnectionId = null
        state.selectedOrderEdgeId = null
        state.pendingConnection = null
        state.fitViewRequest += 1
      })
    },

    exitComponentEditor: () => {
      set((state) => {
        state.editStack = []
        state.selectedBlockIds = []
        state.selectedConnectionId = null
        state.selectedOrderEdgeId = null
        state.pendingConnection = null
        state.fitViewRequest += 1
      })
    },

    upsertComponentDefinition: (component) => {
      set((state) => {
        pushHistory(state)
        const index = state.project.components.findIndex((entry) => entry.id === component.id)
        if (index >= 0) {
          state.project.components[index] = cloneComponentWithMigration(component)
        } else {
          state.project.components.push(cloneComponentWithMigration(component))
        }
      })
    },

    removeComponentDefinition: (id) => {
      const state = useProjectStore.getState()
      const component = state.project.components.find((entry) => entry.id === id)
      if (!component) {
        return { removed: false, reason: 'missing' }
      }
      const used = [state.project, ...state.project.components].some((graph) =>
        graph.blocks.some(
          (block) => block.type === COMPONENT_BLOCK_TYPE && block.params.componentId === id,
        ),
      )
      if (used) {
        return { removed: false, reason: 'used' }
      }
      set((draft) => {
        pushHistory(draft)
        draft.project.components = draft.project.components.filter((entry) => entry.id !== id)
      })
      return { removed: true }
    },

    addComponentInstance: (componentId, position, definition) => {
      let id: string | null = null
      let added = false
      set((state) => {
        let component = state.project.components.find((entry) => entry.id === componentId)
        if (
          definition &&
          (!component || (component.blocks.length === 0 && definition.blocks.length > 0))
        ) {
          if (!component) {
            state.project.components.push(cloneComponentWithMigration(definition))
            component = state.project.components[state.project.components.length - 1]
          } else {
            const index = state.project.components.findIndex((entry) => entry.id === componentId)
            state.project.components[index] = cloneComponentWithMigration(definition)
            component = state.project.components[index]
          }
        }
        if (!component) {
          return
        }
        ensureComponentDependencies(state, component)
        pushHistory(state)
        const graph = currentGraph(state)
        const existing = new Set(graph.blocks.map((block) => block.id))
        const newId = uniqueSemanticId(componentBlockBase(componentId), existing)
        id = newId
        const count =
          graph.blocks.filter(
            (block) =>
              block.type === COMPONENT_BLOCK_TYPE && block.params.componentId === componentId,
          ).length + 1
        graph.blocks.push({
          id: newId,
          type: COMPONENT_BLOCK_TYPE,
          name: `${component.name} ${count}`,
          position,
          params: componentDefaultParams(component),
        })
        state.selectedBlockIds = [newId]
        state.selectedConnectionId = null
        state.selectedOrderEdgeId = null
        added = true
      })
      return added ? id : null
    },

    addFunctionInstance: (functionId, position, definition) => {
      let id: string | null = null
      let added = false
      set((state) => {
        pushHistory(state)
        const graph = currentGraph(state)
        const existing = new Set(graph.blocks.map((block) => block.id))
        const newId = uniqueSemanticId(toSnakeCaseId(functionId) || 'function', existing)
        id = newId
        const count =
          graph.blocks.filter(
            (block) =>
              block.type === FUNCTION_BLOCK_TYPE &&
              typeof block.params.functionDefinition === 'object' &&
              block.params.functionDefinition !== null &&
              (block.params.functionDefinition as { id?: string }).id === functionId,
          ).length + 1
        graph.blocks.push({
          id: newId,
          type: FUNCTION_BLOCK_TYPE,
          name: `${definition.name} ${count}`,
          position,
          params: functionDefaultParams(definition),
        })
        state.selectedBlockIds = [newId]
        state.selectedConnectionId = null
        state.selectedOrderEdgeId = null
        added = true
      })
      return added ? id : null
    },

    addFunctionCallInstance: (module, methodName, position) => {
      const getter = moduleGetter(module)
      const isGetter = Boolean(getter && getter.name === methodName)
      const method = isGetter
        ? undefined
        : module.methods.find((entry) => entry.name === methodName)
      if (!isGetter && !method) {
        return null
      }
      let id: string | null = null
      set((state) => {
        pushHistory(state)
        const graph = currentGraph(state)
        const modules = (state.project.functionModules ??= [])
        const existing = modules.findIndex((entry) => entry.id === module.id)
        const blockIds = new Set(graph.blocks.map((block) => block.id))
        const moduleRaw = module.id.startsWith('builtin.module.')
          ? module.id.slice('builtin.module.'.length)
          : module.id
        const methodRaw = isGetter ? (getter?.name ?? 'get') : methodName
        const newId = uniqueSemanticId(
          `${toSnakeCaseId(moduleRaw) || 'function'}_${toSnakeCaseId(methodRaw) || 'call'}`,
          blockIds,
        )
        id = newId
        const snapshot = structuredClone(module)
        if (existing >= 0) {
          modules[existing] = snapshot
        } else {
          modules.push(snapshot)
        }
        const methodLabel = isGetter
          ? (getter?.label ?? getter?.name ?? 'getter')
          : (method?.label ?? method?.name ?? '')
        const name = `${module.name} · ${methodLabel}`
        const count =
          graph.blocks.filter((block) => block.type === FUNCTION_CALL_BLOCK_TYPE).length + 1
        graph.blocks.push({
          id: newId,
          type: FUNCTION_CALL_BLOCK_TYPE,
          name: count > 1 ? `${name} ${count}` : name,
          position,
          params: {
            moduleId: module.id,
            method: methodName,
            instanceId: 'default',
            ...(isGetter ? { outputs: defaultGetterOutputs(module) } : {}),
          },
        })
        state.selectedBlockIds = [newId]
        state.selectedConnectionId = null
        state.selectedOrderEdgeId = null
      })
      return id
    },

    updateGetterOutputs: (id, outputs) => {
      set((state) => {
        const parsed = splitScopedId(id)
        const graph = resolveScopedGraphDraft(state, parsed.scope)
        const block = graph?.blocks.find((entry) => entry.id === parsed.localId)
        if (!graph || !block || block.type !== FUNCTION_CALL_BLOCK_TYPE) {
          return
        }
        const resolved = resolveFunctionCall(block, state.project.functionModules ?? [])
        if (!resolved?.isGetter) {
          return
        }
        const next = [...new Set(outputs)]
        const previousIds = new Set(resolved.selectedGetterFields.map((field) => field.id))
        const nextIds = new Set(next)
        const removedPorts = new Set([...previousIds].filter((fieldId) => !nextIds.has(fieldId)))
        pushHistory(state)
        block.params = { ...block.params, outputs: next }
        if (removedPorts.size > 0) {
          const removedConnectionIds = new Set(
            graph.connections
              .filter(
                (connection) =>
                  connection.from.blockId === parsed.localId &&
                  removedPorts.has(connection.from.port),
              )
              .map((connection) => connection.id),
          )
          if (removedConnectionIds.size > 0) {
            graph.connections = graph.connections.filter(
              (connection) => !removedConnectionIds.has(connection.id),
            )
            if (state.selectedConnectionId) {
              const selected = splitScopedId(state.selectedConnectionId)
              if (
                scopeKeyOf(selected.scope) === scopeKeyOf(parsed.scope) &&
                removedConnectionIds.has(selected.localId)
              ) {
                state.selectedConnectionId = null
                state.selectedOrderEdgeId = null
              }
            }
          }
        }
      })
    },

    syncFunctionModule: (module) => {
      let affected = 0
      set((state) => {
        const modules = (state.project.functionModules ??= [])
        const index = modules.findIndex((entry) => entry.id === module.id)
        let references = 0
        for (const graph of allGraphs(state.project)) {
          for (const block of graph.blocks) {
            if (block.type === FUNCTION_CALL_BLOCK_TYPE && block.params.moduleId === module.id) {
              references += 1
            }
          }
        }
        if (index < 0 && references === 0) {
          return
        }
        if (index >= 0 && JSON.stringify(modules[index]) === JSON.stringify(module)) {
          return
        }
        pushHistory(state)
        if (index >= 0) {
          modules[index] = structuredClone(module)
        } else {
          modules.push(structuredClone(module))
        }
        affected = references
      })
      return affected
    },

    updateFunctionInstanceInitArg: (moduleId, instanceId, paramId, value) => {
      set((state) => {
        pushHistory(state)
        const instances = (state.project.functionInstances ??= [])
        const existing = instances.find(
          (entry) => entry.moduleId === moduleId && entry.id === instanceId,
        )
        if (existing) {
          existing.initArgs = { ...existing.initArgs, [paramId]: value }
        } else {
          instances.push({
            id: instanceId,
            moduleId,
            initArgs: { [paramId]: value },
          })
        }
      })
    },

    syncFunctionDefinition: (definition) => {
      let updated = 0
      set((state) => {
        const matches: BlockInstance[] = []
        for (const graph of [state.project, ...state.project.components]) {
          for (const block of graph.blocks) {
            if (block.type !== FUNCTION_BLOCK_TYPE) {
              continue
            }
            if (getFunctionDefinitionFromBlock(block)?.id === definition.id) {
              matches.push(block)
            }
          }
        }
        if (matches.length === 0) {
          return
        }
        pushHistory(state)
        for (const block of matches) {
          const nextParams: Record<string, unknown> = {
            ...block.params,
            functionDefinition: structuredClone(definition),
          }
          for (const key of Object.keys(nextParams)) {
            if (
              key !== 'functionDefinition' &&
              !definition.params.some((param) => param.id === key)
            ) {
              delete nextParams[key]
            }
          }
          for (const param of definition.params) {
            if (
              param.id === 'functionDefinition' ||
              param.id === 'componentId' ||
              param.id in nextParams
            ) {
              continue
            }
            nextParams[param.id] = structuredClone(param.defaultValue)
          }
          block.params = nextParams
          updated += 1
        }
      })
      return updated
    },

    createEmptyComponent: (position) => {
      let componentId = ''
      set((state) => {
        pushHistory(state)
        componentId = uniqueSemanticId(
          'component',
          new Set(state.project.components.map((component) => component.id)),
          'component',
        )
        const instanceId = uniqueSemanticId(
          'component_block',
          new Set(currentGraph(state).blocks.map((block) => block.id)),
        )
        let index = 1
        while (state.project.components.some((component) => component.name === `新组件 ${index}`)) {
          index += 1
        }
        const name = `新组件 ${index}`
        const component: ComponentDefinition = {
          id: componentId,
          name,
          description: '空白组件，可自定义接口、参数和内部实现',
          libraryId: 'local',
          libraryName: '本地组件',
          inputs: [],
          outputs: [],
          params: [],
          blocks: [],
          connections: [],
        }
        state.project.components.push(component)
        currentGraph(state).blocks.push({
          id: instanceId,
          type: COMPONENT_BLOCK_TYPE,
          name,
          position,
          params: { componentId },
        })
        state.editStack.push(componentId)
        state.selectedBlockIds = []
        state.selectedConnectionId = null
        state.selectedOrderEdgeId = null
        state.pendingConnection = null
        state.fitViewRequest += 1
      })
      return componentId
    },

    createComponentFromSelection: () => {
      const state = useProjectStore.getState()
      const graph = currentGraphOf(state.project, state.editStack)
      const selectedIds = new Set(state.selectedBlockIds)
      const selectedBlocks = graph.blocks.filter((block) => selectedIds.has(block.id))
      if (selectedBlocks.length === 0) {
        return { ok: false, error: '请先选择至少一个元件' }
      }
      if (
        selectedBlocks.some((block) => block.type === 'scope' || block.type === PROBE_BLOCK_TYPE)
      ) {
        return { ok: false, error: '组件内部暂不支持示波器 / 数显笔' }
      }
      if (
        selectedBlocks.some(
          (block) =>
            block.type === COMPONENT_INPUT_TYPE ||
            block.type === COMPONENT_OUTPUT_TYPE ||
            block.type === COMPONENT_PARAM_TYPE,
        )
      ) {
        return { ok: false, error: '不能把组件接口块再嵌套为组件' }
      }

      const componentId = uniqueSemanticId(
        'component',
        new Set(state.project.components.map((component) => component.id)),
        'component',
      )
      const instanceId = uniqueSemanticId(
        'component_block',
        new Set(graph.blocks.map((block) => block.id)),
      )
      const internalIds = new Set(selectedBlocks.map((block) => block.id))
      const nextInternalId = (base: string): string => {
        const newId = uniqueSemanticId(base, internalIds)
        internalIds.add(newId)
        return newId
      }
      const componentName = `组件 ${state.project.components.length + 1}`
      const minX = Math.min(...selectedBlocks.map((block) => block.position.x))
      const minY = Math.min(...selectedBlocks.map((block) => block.position.y))
      const maxX = Math.max(...selectedBlocks.map((block) => block.position.x))
      const maxY = Math.max(...selectedBlocks.map((block) => block.position.y))
      const centerX = (minX + maxX) / 2
      const centerY = (minY + maxY) / 2

      const internalBlocks: BlockInstance[] = selectedBlocks.map((block) => ({
        ...structuredClone(block),
        position: {
          x: block.position.x - minX + 180,
          y: block.position.y - minY + 80,
        },
      }))
      const internalConnections = graph.connections
        .filter(
          (connection) =>
            selectedIds.has(connection.from.blockId) && selectedIds.has(connection.to.blockId),
        )
        .map((connection) => structuredClone(connection))
      const internalOrderEdges = (graph.orderEdges ?? [])
        .filter(
          (edge) => selectedIds.has(edge.from) && selectedIds.has(edge.to),
        )
        .map((edge) => structuredClone(edge))

      const incoming = graph.connections.filter(
        (connection) =>
          selectedIds.has(connection.to.blockId) && !selectedIds.has(connection.from.blockId),
      )
      const outgoing = graph.connections.filter(
        (connection) =>
          selectedIds.has(connection.from.blockId) && !selectedIds.has(connection.to.blockId),
      )

      const inputs: ComponentPort[] = []
      const outputs: ComponentPort[] = []
      const extIn: Array<{ from: Connection['from']; portId: string }> = []
      const extOut: Array<{ portId: string; to: Connection['to'] }> = []

      incoming.forEach((connection, index) => {
        const targetBlock = selectedBlocks.find((block) => block.id === connection.to.blockId)
        const portId = `in${index + 1}`
        const label = `${targetBlock?.name ?? connection.to.blockId}.${connection.to.port}`
        inputs.push({ id: portId, label })
        const interfaceId = nextInternalId('component_input')
        internalBlocks.push({
          id: interfaceId,
          type: COMPONENT_INPUT_TYPE,
          name: `输入 ${label}`,
          position: { x: 0, y: 110 + index * 90 },
          params: { portId },
        })
        internalConnections.push({
          id: createId('c'),
          from: { blockId: interfaceId, port: 'y' },
          to: { blockId: connection.to.blockId, port: connection.to.port },
        })
        extIn.push({ from: connection.from, portId })
      })

      const groupedOut = new Map<string, { from: Connection['from']; to: Connection['to'][] }>()
      for (const connection of outgoing) {
        const key = `${connection.from.blockId}:${connection.from.port}`
        const group = groupedOut.get(key) ?? { from: connection.from, to: [] }
        group.to.push(connection.to)
        groupedOut.set(key, group)
      }
      let outputIndex = 0
      for (const group of groupedOut.values()) {
        outputIndex += 1
        const sourceBlock = selectedBlocks.find((block) => block.id === group.from.blockId)
        const portId = `out${outputIndex}`
        const label = `${sourceBlock?.name ?? group.from.blockId}.${group.from.port}`
        outputs.push({ id: portId, label })
        const interfaceId = nextInternalId('component_output')
        internalBlocks.push({
          id: interfaceId,
          type: COMPONENT_OUTPUT_TYPE,
          name: `输出 ${label}`,
          position: {
            x: maxX - minX + 380,
            y: 110 + (outputIndex - 1) * 90,
          },
          params: { portId },
        })
        internalConnections.push({
          id: createId('c'),
          from: { blockId: group.from.blockId, port: group.from.port },
          to: { blockId: interfaceId, port: 'u' },
        })
        for (const target of group.to) {
          extOut.push({ portId, to: target })
        }
      }

      const component: ComponentDefinition = {
        id: componentId,
        name: componentName,
        description: '由选区创建的组件',
        libraryId: 'local',
        libraryName: '本地组件',
        inputs,
        outputs,
        params: [],
        blocks: internalBlocks,
        connections: internalConnections,
        ...(internalOrderEdges.length > 0 ? { orderEdges: internalOrderEdges } : {}),
      }
      set((draft) => {
        pushHistory(draft)
        const parent = currentGraph(draft)
        parent.blocks = parent.blocks.filter((block) => !selectedIds.has(block.id))
        parent.connections = parent.connections.filter(
          (connection) =>
            !selectedIds.has(connection.from.blockId) && !selectedIds.has(connection.to.blockId),
        )
        if (parent.orderEdges) {
          parent.orderEdges = parent.orderEdges.filter(
            (edge) => !selectedIds.has(edge.from) && !selectedIds.has(edge.to),
          )
        }
        parent.blocks.push({
          id: instanceId,
          type: COMPONENT_BLOCK_TYPE,
          name: componentName,
          position: { x: centerX, y: centerY },
          params: componentDefaultParams(component),
        })
        draft.project.components.push(component)
        for (const entry of extIn) {
          parent.connections.push({
            id: createId('c'),
            from: entry.from,
            to: { blockId: instanceId, port: entry.portId },
          })
        }
        for (const entry of extOut) {
          parent.connections.push({
            id: createId('c'),
            from: { blockId: instanceId, port: entry.portId },
            to: entry.to,
          })
        }
        draft.editStack.push(componentId)
        draft.selectedBlockIds = []
        draft.selectedConnectionId = null
        draft.selectedOrderEdgeId = null
        draft.pendingConnection = null
        draft.fitViewRequest += 1
      })
      return { ok: true, componentId }
    },

    updateComponentMeta: (id, patch) => {
      set((state) => {
        const component = state.project.components.find((entry) => entry.id === id)
        if (!component) {
          return
        }
        pushHistory(state)
        const previousName = component.name
        component.name = patch.name ?? component.name
        component.description = patch.description ?? component.description
        if (component.name !== previousName) {
          for (const graph of allGraphs(state.project)) {
            for (const block of graph.blocks) {
              if (
                block.type === COMPONENT_BLOCK_TYPE &&
                block.params.componentId === component.id &&
                (block.name === previousName || block.name.startsWith(`${previousName} `))
              ) {
                block.name = `${component.name}${block.name.slice(previousName.length)}`
              }
            }
          }
        }
      })
    },

    addComponentPort: (componentId, direction) => {
      let portId: string | null = null
      set((state) => {
        const component = state.project.components.find((entry) => entry.id === componentId)
        if (!component) {
          return
        }
        pushHistory(state)
        const ports = direction === 'input' ? component.inputs : component.outputs
        const prefix = direction === 'input' ? 'in' : 'out'
        let index = 1
        while (ports.some((port) => port.id === `${prefix}${index}`)) {
          index += 1
        }
        portId = `${prefix}${index}`
        const label = `${direction === 'input' ? '输入' : '输出'} ${index}`
        ports.push({ id: portId, label })
        const type = direction === 'input' ? COMPONENT_INPUT_TYPE : COMPONENT_OUTPUT_TYPE
        const interfaceId = uniqueSemanticId(
          direction === 'input' ? 'component_input' : 'component_output',
          new Set(component.blocks.map((block) => block.id)),
        )
        const minX = component.blocks.length
          ? Math.min(...component.blocks.map((block) => block.position.x))
          : 0
        const minY = component.blocks.length
          ? Math.min(...component.blocks.map((block) => block.position.y))
          : 0
        const maxX = component.blocks.length
          ? Math.max(...component.blocks.map((block) => block.position.x))
          : 0
        component.blocks.push({
          id: interfaceId,
          type,
          name: `${direction === 'input' ? '输入' : '输出'} ${label}`,
          position: {
            x: direction === 'input' ? minX - 180 : maxX + 220,
            y: minY + ports.length * 90,
          },
          params: { portId },
        })
      })
      return portId
    },

    removeComponentPort: (componentId, direction, portId) => {
      set((state) => {
        const component = state.project.components.find((entry) => entry.id === componentId)
        if (!component) {
          return
        }
        pushHistory(state)
        if (direction === 'input') {
          component.inputs = component.inputs.filter((port) => port.id !== portId)
        } else {
          component.outputs = component.outputs.filter((port) => port.id !== portId)
        }
        const type = direction === 'input' ? COMPONENT_INPUT_TYPE : COMPONENT_OUTPUT_TYPE
        const blockIds = new Set(
          component.blocks
            .filter((block) => block.type === type && block.params.portId === portId)
            .map((block) => block.id),
        )
        component.blocks = component.blocks.filter((block) => !blockIds.has(block.id))
        component.connections = component.connections.filter(
          (connection) =>
            !blockIds.has(connection.from.blockId) && !blockIds.has(connection.to.blockId),
        )
        for (const graph of allGraphs(state.project)) {
          graph.connections = graph.connections.filter((connection) => {
            const target = graph.blocks.find((block) => block.id === connection.to.blockId)
            const source = graph.blocks.find((block) => block.id === connection.from.blockId)
            if (
              direction === 'input' &&
              target?.type === COMPONENT_BLOCK_TYPE &&
              target.params.componentId === componentId &&
              connection.to.port === portId
            ) {
              return false
            }
            if (
              direction === 'output' &&
              source?.type === COMPONENT_BLOCK_TYPE &&
              source.params.componentId === componentId &&
              connection.from.port === portId
            ) {
              return false
            }
            return true
          })
        }
      })
    },

    updateComponentPort: (componentId, direction, portId, patch) => {
      set((state) => {
        const component = state.project.components.find((entry) => entry.id === componentId)
        if (!component) {
          return
        }
        pushHistory(state)
        const ports = direction === 'input' ? component.inputs : component.outputs
        const port = ports.find((entry) => entry.id === portId)
        if (port) {
          port.label = patch.label ?? port.label
          port.unit = patch.unit ?? port.unit
          if ('kind' in patch) {
            port.kind = patch.kind
          }
          if ('optional' in patch) {
            port.optional = patch.optional
          }
          const type = direction === 'input' ? COMPONENT_INPUT_TYPE : COMPONENT_OUTPUT_TYPE
          for (const block of component.blocks) {
            if (block.type === type && block.params.portId === portId) {
              block.name = `${direction === 'input' ? '输入' : '输出'} ${port.label}`
            }
          }
        }
      })
    },

    addComponentParam: (componentId) => {
      let paramId: string | null = null
      set((state) => {
        const component = state.project.components.find((entry) => entry.id === componentId)
        if (!component) {
          return
        }
        pushHistory(state)
        let index = 1
        while (component.params.some((param) => param.id === `p${index}`)) {
          index += 1
        }
        paramId = `p${index}`
        component.params.push({
          id: paramId,
          label: `参数 ${index}`,
          kind: 'number',
          defaultValue: 0,
          step: 0.1,
        })
        const maxX = component.blocks.length
          ? Math.max(...component.blocks.map((block) => block.position.x))
          : 0
        component.blocks.push({
          id: uniqueSemanticId(
            'component_param',
            new Set(component.blocks.map((block) => block.id)),
          ),
          type: COMPONENT_PARAM_TYPE,
          name: `参数 ${index}`,
          position: { x: maxX + 220, y: 110 + component.params.length * 90 },
          params: { paramId },
        })
      })
      return paramId
    },

    removeComponentParam: (componentId, paramId) => {
      set((state) => {
        const component = state.project.components.find((entry) => entry.id === componentId)
        if (!component) {
          return
        }
        const param = component.params.find((entry) => entry.id === paramId)
        if (!param) {
          return
        }
        pushHistory(state)
        component.params = component.params.filter((entry) => entry.id !== paramId)
        const blockIds = new Set(
          component.blocks
            .filter(
              (block) => block.type === COMPONENT_PARAM_TYPE && block.params.paramId === paramId,
            )
            .map((block) => block.id),
        )
        component.blocks = component.blocks.filter((block) => !blockIds.has(block.id))
        component.connections = component.connections.filter(
          (connection) =>
            !blockIds.has(connection.from.blockId) && !blockIds.has(connection.to.blockId),
        )
        for (const block of component.blocks) {
          for (const [key, value] of Object.entries(block.params)) {
            if (
              typeof value === 'object' &&
              value !== null &&
              (value as { $param?: unknown }).$param === paramId
            ) {
              block.params[key] = structuredClone(param.defaultValue)
            }
          }
        }
        for (const graph of allGraphs(state.project)) {
          for (const block of graph.blocks) {
            if (block.type === COMPONENT_BLOCK_TYPE && block.params.componentId === componentId) {
              delete block.params[paramId]
            }
          }
        }
      })
    },

    updateComponentParam: (componentId, paramId, patch) => {
      set((state) => {
        const component = state.project.components.find((entry) => entry.id === componentId)
        if (!component) {
          return
        }
        const param = component.params.find((entry) => entry.id === paramId)
        if (!param) {
          return
        }
        pushHistory(state)
        Object.assign(param, patch)
        for (const block of component.blocks) {
          if (block.type === COMPONENT_PARAM_TYPE && block.params.paramId === paramId) {
            block.name = `参数 ${param.label}`
          }
        }
      })
    },

    setGlobal: (patch) => {
      set((state) => {
        pushHistory(state)
        state.project.global = { ...state.project.global, ...patch }
      })
    },

    setFlatMode: (enabled) => {
      set((state) => {
        pushHistory(state)
        if (enabled) {
          state.project.flatMode = true
        } else {
          delete state.project.flatMode
        }
      })
    },

    setOrderPolicy: (policy) => {
      set((state) => {
        pushHistory(state)
        state.project.orderPolicy = policy
      })
    },

    setMetaName: (name) => {
      set((state) => {
        pushHistory(state)
        state.project.meta.name = name
      })
    },

    markProjectSaved: (updatedAt) => {
      set((state) => {
        state.project.meta.updatedAt = updatedAt
      })
    },
  })),
)

export function getProjectSnapshot(): Project {
  return useProjectStore.getState().project
}
