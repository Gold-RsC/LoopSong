import { COMPONENT_INPUT_TYPE, COMPONENT_OUTPUT_TYPE } from '../components/definitions'
import type { BlockInstance, ComponentDefinition } from '../schema/project'

/** 与 `.react-flow__node-block` 的固定宽度保持一致。 */
export const NODE_WIDTH = 196
/** 实测节点高度上限为 171px，这里取 180px 作为布局与审计的统一安全值。 */
export const NODE_HEIGHT = 180

/** 列与列之间保留的走线通道宽度。 */
const COLUMN_GAP = 120
/** 同一列内节点之间保留的走线通道高度。 */
const ROW_GAP = 80
/** 接口列与内部计算图之间的水平走线通道。 */
const INTERFACE_GAP = 200
const INTERFACE_Y = 80
const INTERFACE_STEP = 200

const COLUMN_CLUSTER = 120

interface InternalColumn {
  x: number
  blocks: BlockInstance[]
}

function sortInternals(blocks: BlockInstance[]): InternalColumn[] {
  const columns: InternalColumn[] = []
  const ordered = [...blocks].sort(
    (left, right) => left.position.x - right.position.x || left.position.y - right.position.y,
  )
  for (const block of ordered) {
    const current = columns[columns.length - 1]
    if (current && Math.abs(block.position.x - current.x) <= COLUMN_CLUSTER) {
      current.blocks.push(block)
      continue
    }
    columns.push({ x: block.position.x, blocks: [block] })
  }
  for (const column of columns) {
    column.blocks.sort(
      (left, right) => left.position.y - right.position.y || left.position.x - right.position.x,
    )
  }
  return columns
}

/**
 * 组件接口节点定位规范：
 * - componentInput 放在内部计算图的左侧；
 * - componentOutput 放在内部计算图的右侧；
 * - 内部块按原始拓扑顺序重排成列，并以真实节点面积（196px 宽、按 180px 高度上限）
 *   预留列间距和行间距，避免元件互相重叠、导线贴着元件走。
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
  const minY = Math.min(...internal.map((block) => block.position.y))
  const columns = sortInternals(internal)

  let columnLeft = minX
  for (const column of columns) {
    column.blocks.forEach((block, index) => {
      block.position = {
        x: columnLeft,
        y: minY + index * (NODE_HEIGHT + ROW_GAP),
      }
    })
    columnLeft += NODE_WIDTH + COLUMN_GAP
  }
  const internalRight = columnLeft - COLUMN_GAP

  inputs.forEach((block, index) => {
    block.position = {
      x: minX - INTERFACE_GAP - NODE_WIDTH,
      y: INTERFACE_Y + index * INTERFACE_STEP,
    }
  })
  outputs.forEach((block, index) => {
    block.position = {
      x: internalRight + INTERFACE_GAP,
      y: INTERFACE_Y + index * INTERFACE_STEP,
    }
  })
  return result
}
