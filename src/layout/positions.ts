import { COMPONENT_INPUT_TYPE, COMPONENT_OUTPUT_TYPE } from '../components/definitions'
import type { ComponentDefinition } from '../schema/project'

const INTERFACE_GAP = 240
const INTERFACE_Y = 80
const INTERFACE_STEP = 110

/**
 * 组件接口节点定位规范：
 * - componentInput 放在内部计算图的左侧；
 * - componentOutput 放在内部计算图的右侧；
 * - 参数源和其他内部块保持原位置。
 *
 * 只用于生成内置/示例组件定义，不会在导入用户工程时移动用户节点。
 */
export function normalizeInterfacePositions(component: ComponentDefinition): ComponentDefinition {
  const result = structuredClone(component)
  const inputs = result.blocks.filter((block) => block.type === COMPONENT_INPUT_TYPE)
  const outputs = result.blocks.filter((block) => block.type === COMPONENT_OUTPUT_TYPE)
  const internal = result.blocks.filter(
    (block) => block.type !== COMPONENT_INPUT_TYPE && block.type !== COMPONENT_OUTPUT_TYPE,
  )
  if (internal.length === 0) {
    return result
  }
  const minX = Math.min(...internal.map((block) => block.position.x))
  const maxX = Math.max(...internal.map((block) => block.position.x))
  inputs.forEach((block, index) => {
    block.position = { x: minX - INTERFACE_GAP, y: INTERFACE_Y + index * INTERFACE_STEP }
  })
  outputs.forEach((block, index) => {
    block.position = { x: maxX + INTERFACE_GAP, y: INTERFACE_Y + index * INTERFACE_STEP }
  })
  return result
}
