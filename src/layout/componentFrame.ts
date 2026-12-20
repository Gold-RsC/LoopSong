import {
  COMPONENT_BLOCK_TYPE,
  COMPONENT_TRIGGER_PORT_ID,
  findComponentDefinition,
  getDefinitionForBlock,
} from '../components/definitions'
import type {
  BlockInstance,
  ComponentDefinition,
  ComponentPresentation,
  FunctionModuleDefinition,
} from '../schema/project'
import { estimateRenderedBlockHeight } from './blockHeight'
import { NODE_HEIGHT, NODE_WIDTH } from './positions'

/** 扁平模式的固定头部高度，与 CSS `.flow-node-flat .flow-node-header` 保持一致。 */
export const FLAT_HEADER_HEIGHT = 32
export const FLAT_PADDING_X = 14
export const FLAT_PADDING_Y = 14
export const FLAT_PORT_RAIL_WIDTH = 84
export const FLAT_PORT_ROW_HEIGHT = 24
const FLAT_EMPTY_CONTENT_WIDTH = NODE_WIDTH
const FLAT_EMPTY_CONTENT_HEIGHT = 96

export interface ComponentFramePreviewRect {
  x: number
  y: number
  width: number
  height: number
}

export interface ComponentFrameBlock {
  block: BlockInstance
  x: number
  y: number
  width: number
  height: number
  /** 嵌套组件同样以扁平模式展现时的递归布局。 */
  nested?: ComponentFrameLayout
}

export interface ComponentFrameLayout {
  width: number
  height: number
  headerHeight: number
  inputRailWidth: number
  outputRailWidth: number
  /** 内部预览内容区域（相对组件框左上角）。 */
  preview: ComponentFramePreviewRect
  blocks: ComponentFrameBlock[]
}

export function resolveComponentPresentation(
  component: Pick<ComponentDefinition, 'presentation'> | undefined,
): ComponentPresentation {
  return component?.presentation === 'flat' ? 'flat' : 'node'
}

/** 判断某块是否为以“扁平模式”展现的组件实例。 */
export function isFlatComponentBlock(
  block: BlockInstance,
  components: ComponentDefinition[],
): boolean {
  if (block.type !== COMPONENT_BLOCK_TYPE) {
    return false
  }
  const componentId = typeof block.params.componentId === 'string' ? block.params.componentId : ''
  const component = findComponentDefinition(components, componentId)
  return resolveComponentPresentation(component) === 'flat'
}

function blockIsTriggeredInGraph(
  blockId: string,
  connections: ComponentDefinition['connections'],
): boolean {
  return connections.some(
    (connection) =>
      connection.to.blockId === blockId && connection.to.port === COMPONENT_TRIGGER_PORT_ID,
  )
}

interface ComputeOptions {
  includeDone?: boolean
  components?: ComponentDefinition[]
  functionModules?: FunctionModuleDefinition[]
  stack?: string[]
}

function computeFrameLayoutInternal(
  component: ComponentDefinition,
  options: ComputeOptions = {},
): ComponentFrameLayout {
  const components = options.components ?? []
  const functionModules = options.functionModules ?? []
  const stack = options.stack ?? []
  const includeDone = options.includeDone ?? false
  const inputsCount = component.inputs.length + 1 // 触发输入 __trigger
  const outputsCount = component.outputs.length + (includeDone ? 1 : 0)
  const inputRailWidth = FLAT_PORT_RAIL_WIDTH
  const outputRailWidth = outputsCount > 0 ? FLAT_PORT_RAIL_WIDTH : 0
  const railHeight = Math.max(
    inputsCount * FLAT_PORT_ROW_HEIGHT,
    outputsCount * FLAT_PORT_ROW_HEIGHT,
    0,
  )

  const placed: ComponentFrameBlock[] = []
  let minX = Number.POSITIVE_INFINITY
  let minY = Number.POSITIVE_INFINITY
  let maxX = Number.NEGATIVE_INFINITY
  let maxY = Number.NEGATIVE_INFINITY
  for (const block of component.blocks) {
    let width = NODE_WIDTH
    let height = NODE_HEIGHT
    let nested: ComponentFrameLayout | undefined
    const blockTriggered = blockIsTriggeredInGraph(block.id, component.connections)
    let resolvedSize = false
    if (block.type === COMPONENT_BLOCK_TYPE) {
      const nestedId = typeof block.params.componentId === 'string' ? block.params.componentId : ''
      const nestedComponent = findComponentDefinition(components, nestedId)
      if (
        nestedComponent &&
        resolveComponentPresentation(nestedComponent) === 'flat' &&
        !stack.includes(nestedComponent.id)
      ) {
        nested = computeFrameLayoutInternal(nestedComponent, {
          components,
          functionModules,
          includeDone: blockTriggered,
          stack: [...stack, component.id],
        })
        width = nested.width
        height = nested.height
        resolvedSize = true
      }
    }
    if (!resolvedSize) {
      const definition = getDefinitionForBlock(block, components, functionModules, {
        includeDone: blockTriggered,
      })
      if (definition) {
        height = estimateRenderedBlockHeight(block, definition)
      }
    }
    placed.push({
      block,
      x: block.position.x,
      y: block.position.y,
      width,
      height,
      ...(nested ? { nested } : {}),
    })
    minX = Math.min(minX, block.position.x)
    minY = Math.min(minY, block.position.y)
    maxX = Math.max(maxX, block.position.x + width)
    maxY = Math.max(maxY, block.position.y + height)
  }

  const contentWidth =
    placed.length > 0 ? Math.max(maxX - minX, NODE_WIDTH) : FLAT_EMPTY_CONTENT_WIDTH
  const contentHeight =
    placed.length > 0 ? Math.max(maxY - minY, NODE_HEIGHT) : FLAT_EMPTY_CONTENT_HEIGHT
  const bodyHeight = Math.max(contentHeight + FLAT_PADDING_Y * 2, railHeight + FLAT_PADDING_Y * 2)
  const preview: ComponentFramePreviewRect = {
    x: inputRailWidth + FLAT_PADDING_X,
    y: FLAT_HEADER_HEIGHT + Math.round((bodyHeight - contentHeight) / 2),
    width: contentWidth,
    height: contentHeight,
  }
  for (const entry of placed) {
    entry.x = entry.x - minX + preview.x
    entry.y = entry.y - minY + preview.y
  }
  return {
    width: inputRailWidth + FLAT_PADDING_X * 2 + contentWidth + outputRailWidth,
    height: FLAT_HEADER_HEIGHT + bodyHeight,
    headerHeight: FLAT_HEADER_HEIGHT,
    inputRailWidth,
    outputRailWidth,
    preview,
    blocks: placed,
  }
}

/** 计算组件以扁平模式展现时的画布框尺寸与内部预览布局（支持组件嵌套）。 */
export function computeComponentFrameLayout(
  component: ComponentDefinition,
  options: {
    includeDone?: boolean
    components?: ComponentDefinition[]
    functionModules?: FunctionModuleDefinition[]
  } = {},
): ComponentFrameLayout {
  return computeFrameLayoutInternal(component, {
    includeDone: options.includeDone,
    components: options.components,
    functionModules: options.functionModules,
    stack: [component.id],
  })
}

/** 组件实例块在画布上的实际占用尺寸：扁平模式使用展开框尺寸，其余使用标准节点尺寸。 */
export function componentBlockSize(
  block: BlockInstance,
  components: ComponentDefinition[],
  options: { includeDone?: boolean; functionModules?: FunctionModuleDefinition[] } = {},
): { width: number; height: number; layout?: ComponentFrameLayout } {
  if (block.type === COMPONENT_BLOCK_TYPE) {
    const componentId = typeof block.params.componentId === 'string' ? block.params.componentId : ''
    const component = findComponentDefinition(components, componentId)
    if (component && resolveComponentPresentation(component) === 'flat') {
      const layout = computeComponentFrameLayout(component, {
        components,
        functionModules: options.functionModules,
        includeDone: options.includeDone,
      })
      return { width: layout.width, height: layout.height, layout }
    }
  }
  return { width: NODE_WIDTH, height: NODE_HEIGHT }
}
