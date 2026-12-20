import { getDefinitionForBlock } from '../components/definitions'
import type {
  BlockInstance,
  ComponentDefinition,
  FunctionModuleDefinition,
} from '../schema/project'
import { estimateRenderedBlockHeight } from './blockHeight'
import { componentBlockSize } from './componentFrame'
import { NODE_WIDTH } from './positions'

export interface BlockSize {
  width: number
  height: number
  /** 扁平模式组件时附带展开框布局。 */
  layout?: ReturnType<typeof componentBlockSize>['layout']
}

/**
 * 估算块在画布上的实际占用尺寸：
 * - 扁平模式的组件使用展开框尺寸（递归包含嵌套扁平组件）；
 * - 普通元件 / 节点展现的组件按头部 + 端口行 + 节点参数行 + 探针读数区计算，
 *   与 `.flow-node` CSS 布局保持一致，避免高节点在自动布局 / 布局审计中互相遮挡。
 */
export function estimateBlockSize(
  block: BlockInstance,
  components: ComponentDefinition[] = [],
  options: {
    includeDone?: boolean
    functionModules?: FunctionModuleDefinition[]
    flatMode?: boolean
  } = {},
): BlockSize {
  const functionModules = options.functionModules ?? []
  const flatSize = componentBlockSize(block, components, {
    includeDone: options.includeDone,
    functionModules,
    flatMode: options.flatMode,
  })
  if (flatSize.layout) {
    return { width: flatSize.width, height: flatSize.height, layout: flatSize.layout }
  }
  const definition = getDefinitionForBlock(block, components, functionModules, {
    includeDone: options.includeDone,
  })
  if (!definition) {
    return { width: NODE_WIDTH, height: 180 }
  }
  return {
    width: NODE_WIDTH,
    height: estimateRenderedBlockHeight(block, definition),
  }
}
