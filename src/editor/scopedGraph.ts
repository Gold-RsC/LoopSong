import { COMPONENT_BLOCK_TYPE, getResolvedComponentParams } from '../components/definitions'
import type {
  BlockInstance,
  ComponentDefinition,
  Connection,
  FunctionModuleDefinition,
  OrderEdge,
  Project,
} from '../schema/project'
import { computeComponentFrameLayout, type ComponentFrameLayout } from '../layout/componentFrame'

export interface ScopedGraph {
  blocks: BlockInstance[]
  connections: Connection[]
  orderEdges: OrderEdge[]
  /** 当前图所属组件定义；顶层画布为 null。 */
  component: ComponentDefinition | null
}

export interface ScopedBlockResolution {
  block: BlockInstance
  graph: ScopedGraph
  localId: string
  /** 组件实例链（如 `loop_1::inner_1`）；顶层节点为空字符串。 */
  scopePrefix: string
  /** 是否为嵌入在扁平组件框内的内部块。 */
  internal: boolean
  /** 内部块所属组件实例的已解析参数（用于显示 `$param` 绑定值）。 */
  parentParams?: Record<string, unknown>
}

export interface ScopedConnectionResolution {
  connection: Connection
  graph: ScopedGraph
  localId: string
  scopePrefix: string
  internal: boolean
}

export interface ParsedScopedId {
  scope: string[]
  localId: string
}

export function parseScopedId(id: string): ParsedScopedId {
  const parts = id.split('::')
  return { scope: parts.slice(0, -1), localId: parts[parts.length - 1] }
}

export function makeScopedId(scopePrefix: string, localId: string): string {
  return scopePrefix ? `${scopePrefix}::${localId}` : localId
}

export function currentScopedGraphOf(project: Project, editStack: string[]): ScopedGraph {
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

function resolveGraphByScope(
  project: Project,
  editStack: string[],
  scope: string[],
): ScopedGraph | undefined {
  let graph = currentScopedGraphOf(project, editStack)
  for (const segment of scope) {
    const instance = graph.blocks.find((block) => block.id === segment)
    if (instance?.type !== COMPONENT_BLOCK_TYPE) {
      return undefined
    }
    const componentId =
      typeof instance.params.componentId === 'string' ? instance.params.componentId : ''
    const component = project.components.find((candidate) => candidate.id === componentId)
    if (!component) {
      return undefined
    }
    graph = {
      blocks: component.blocks,
      connections: component.connections,
      orderEdges: component.orderEdges ?? [],
      component,
    }
  }
  return graph
}

function resolveComponentByInstanceChain(
  project: Project,
  editStack: string[],
  chain: string[],
): { component: ComponentDefinition; params: Record<string, unknown> } | undefined {
  let graph = currentScopedGraphOf(project, editStack)
  let params: Record<string, unknown> | undefined
  let component: ComponentDefinition | undefined
  for (const segment of chain) {
    const instance = graph.blocks.find((block) => block.id === segment)
    if (instance?.type !== COMPONENT_BLOCK_TYPE) {
      return undefined
    }
    const componentId =
      typeof instance.params.componentId === 'string' ? instance.params.componentId : ''
    component = project.components.find((candidate) => candidate.id === componentId)
    if (!component) {
      return undefined
    }
    params = getResolvedComponentParams(instance, component, params)
    graph = {
      blocks: component.blocks,
      connections: component.connections,
      orderEdges: component.orderEdges ?? [],
      component,
    }
  }
  if (!component) {
    return undefined
  }
  return { component, params: params ?? {} }
}

export function resolveScopedBlock(
  project: Project,
  editStack: string[],
  scopedId: string,
): ScopedBlockResolution | undefined {
  const { scope, localId } = parseScopedId(scopedId)
  const graph = resolveGraphByScope(project, editStack, scope)
  if (!graph) {
    return undefined
  }
  const block = graph.blocks.find((candidate) => candidate.id === localId)
  if (!block) {
    return undefined
  }
  if (scope.length === 0) {
    return {
      block,
      graph,
      localId,
      scopePrefix: '',
      internal: false,
    }
  }
  const resolvedComponent = resolveComponentByInstanceChain(project, editStack, scope)
  return {
    block,
    graph,
    localId,
    scopePrefix: scope.join('::'),
    internal: true,
    parentParams: resolvedComponent?.params,
  }
}

export function resolveScopedConnection(
  project: Project,
  editStack: string[],
  scopedId: string,
): ScopedConnectionResolution | undefined {
  const { scope, localId } = parseScopedId(scopedId)
  const graph = resolveGraphByScope(project, editStack, scope)
  if (!graph) {
    return undefined
  }
  const connection = graph.connections.find((candidate) => candidate.id === localId)
  if (!connection) {
    return undefined
  }
  return {
    connection,
    graph,
    localId,
    scopePrefix: scope.join('::'),
    internal: scope.length > 0,
  }
}

export interface ScopedOrderEdgeResolution {
  orderEdge: OrderEdge
  graph: ScopedGraph
  localId: string
  scopePrefix: string
  internal: boolean
}

export function resolveScopedOrderEdge(
  project: Project,
  editStack: string[],
  scopedId: string,
): ScopedOrderEdgeResolution | undefined {
  const { scope, localId } = parseScopedId(scopedId)
  const graph = resolveGraphByScope(project, editStack, scope)
  if (!graph) {
    return undefined
  }
  const orderEdge = graph.orderEdges.find((candidate) => candidate.id === localId)
  if (!orderEdge) {
    return undefined
  }
  return {
    orderEdge,
    graph,
    localId,
    scopePrefix: scope.join('::'),
    internal: scope.length > 0,
  }
}

export interface FlatEmbeddedNode {
  id: string
  block: BlockInstance
  scopePrefix: string
  parentId?: string
  /** 相对于父扁平框的坐标（仅内部节点）。 */
  framePosition?: { x: number; y: number }
  /** 拖拽坐标换算：定义坐标 = 框内坐标 + offset。 */
  dragOffset?: { x: number; y: number }
  /** 框内可拖拽的最小坐标（不越过预览区域左上角）。 */
  dragMin?: { x: number; y: number }
  /** 布局占位尺寸（用于嵌套组件框和拖拽判定）。 */
  size: { width: number; height: number }
  flatLayout?: ComponentFrameLayout
}

export interface FlatEmbeddedScope {
  scopePrefix: string
  parentId?: string
  graph: ScopedGraph
  params?: Record<string, unknown>
  triggerConnectedIds: Set<string>
  layout?: ComponentFrameLayout
}

export interface FlatEmbeddingOptions {
  flatMode: boolean
  components: ComponentDefinition[]
  functionModules?: FunctionModuleDefinition[]
  /** 根图（顶层或组件编辑器当前组件）由调用方传入。 */
  rootGraph: ScopedGraph
  rootParams?: Record<string, unknown>
}

export interface FlatEmbedding {
  nodes: FlatEmbeddedNode[]
  scopes: FlatEmbeddedScope[]
}

export function buildFlatEmbedding(options: FlatEmbeddingOptions): FlatEmbedding {
  const { flatMode, components, rootGraph } = options
  const functionModules = options.functionModules ?? []
  const nodes: FlatEmbeddedNode[] = []
  const scopes: FlatEmbeddedScope[] = []

  const visitScope = (
    scopeGraph: ScopedGraph,
    scopePrefix: string,
    layout: ComponentFrameLayout | undefined,
    params: Record<string, unknown> | undefined,
    stack: string[],
  ): void => {
    const parentId = scopePrefix || undefined
    const triggerConnectedIds = new Set(
      scopeGraph.connections
        .filter((connection) => connection.to.port === '__trigger')
        .map((connection) => connection.to.blockId),
    )
    const layoutById = new Map(layout?.blocks.map((entry) => [entry.block.id, entry]) ?? [])
    scopes.push({
      scopePrefix,
      parentId,
      graph: scopeGraph,
      params,
      triggerConnectedIds,
      layout,
    })
    for (const block of scopeGraph.blocks) {
      const id = makeScopedId(scopePrefix, block.id)
      const entry = layoutById.get(block.id)
      let flatLayout: ComponentFrameLayout | undefined
      let childScope: ScopedGraph | undefined
      let childLayout: ComponentFrameLayout | undefined
      let childParams: Record<string, unknown> | undefined
      const isFlatComponent =
        flatMode &&
        block.type === COMPONENT_BLOCK_TYPE &&
        (() => {
          const componentId =
            typeof block.params.componentId === 'string' ? block.params.componentId : ''
          const component = components.find((candidate) => candidate.id === componentId)
          if (!component || stack.includes(component.id)) {
            return false
          }
          flatLayout = computeComponentFrameLayout(component, {
            components,
            functionModules,
            includeDone: triggerConnectedIds.has(block.id),
          })
          childLayout = flatLayout
          childParams = getResolvedComponentParams(block, component, params)
          childScope = {
            blocks: component.blocks,
            connections: component.connections,
            orderEdges: component.orderEdges ?? [],
            component,
          }
          stack.push(component.id)
          return true
        })()
      nodes.push({
        id,
        block,
        scopePrefix,
        ...(parentId ? { parentId } : {}),
        ...(entry
          ? {
              framePosition: { x: entry.x, y: entry.y },
              dragOffset: layout
                ? { x: layout.origin.x - layout.preview.x, y: layout.origin.y - layout.preview.y }
                : { x: 0, y: 0 },
              dragMin: layout ? { x: layout.preview.x, y: layout.preview.y } : undefined,
            }
          : {}),
        size: { width: entry?.width ?? 196, height: entry?.height ?? 180 },
        ...(flatLayout ? { flatLayout } : {}),
      })
      if (isFlatComponent && childScope && childLayout) {
        visitScope(childScope, id, childLayout, childParams, stack)
        stack.pop()
      }
    }
  }

  visitScope(rootGraph, '', undefined, options.rootParams, [])
  return { nodes, scopes }
}
