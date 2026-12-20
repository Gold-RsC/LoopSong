import { PROBE_BLOCK_TYPE } from '../blocks/catalog'
import type { BlockDefinition } from '../blocks/catalog'
import {
  COMPONENT_INPUT_TYPE,
  COMPONENT_OUTPUT_TYPE,
  COMPONENT_TRIGGER_PORT_ID,
} from '../components/definitions'
import type { BlockInstance } from '../schema/project'

/** 与节点 CSS 尺寸一致的布局高度估算常量。 */
export const NODE_BORDER_HEIGHT = 2
export const NODE_HEADER_HEIGHT = 31
export const NODE_BODY_PADDING = 9
export const PORT_ROW_HEIGHT = 21
export const TRIGGER_PORT_MARGIN = 3
export const PARAMS_BASE_HEIGHT = 13
export const PARAM_ROW_HEIGHT = 11
export const PARAM_ROW_GAP = 2
export const PROBE_READOUT_HEIGHT = 69

function paramsRowHeight(nodeFieldCount: number): number {
  if (nodeFieldCount <= 0) {
    return 0
  }
  const rows = Math.ceil(nodeFieldCount / 2)
  return PARAMS_BASE_HEIGHT + rows * PARAM_ROW_HEIGHT + (rows - 1) * PARAM_ROW_GAP
}

/** 估算普通（非扁平模式展开）节点按 BlockNode DOM 结构渲染后的实际高度。 */
export function estimateRenderedBlockHeight(
  block: BlockInstance,
  definition: BlockDefinition,
): number {
  const renderedInputs = block.type === COMPONENT_INPUT_TYPE ? [] : definition.inputs
  const renderedOutputs = block.type === COMPONENT_OUTPUT_TYPE ? [] : definition.outputs
  const portCount = renderedInputs.length + renderedOutputs.length
  const triggerMargin = renderedInputs.some((port) => port.id === COMPONENT_TRIGGER_PORT_ID)
    ? TRIGGER_PORT_MARGIN
    : 0
  const bodyHeight = NODE_BODY_PADDING + portCount * PORT_ROW_HEIGHT + triggerMargin
  const probeHeight = block.type === PROBE_BLOCK_TYPE ? PROBE_READOUT_HEIGHT : 0
  const paramsHeight = paramsRowHeight(definition.nodeFields?.length ?? 0)
  return NODE_BORDER_HEIGHT + NODE_HEADER_HEIGHT + probeHeight + bodyHeight + paramsHeight
}
