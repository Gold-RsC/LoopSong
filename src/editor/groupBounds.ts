import { NODE_HEIGHT, NODE_WIDTH } from '../layout/positions'
import type { BlockInstance, ProjectGroup } from '../schema/project'

export interface GroupBox {
  left: number
  top: number
  right: number
  bottom: number
}

const PADDING_X = 26
const PADDING_BOTTOM = 26
const PADDING_TOP = 46

export function computeGroupBounds(
  groups: ProjectGroup[],
  blocks: BlockInstance[],
  sizes?: ReadonlyMap<string, { width?: number; height?: number }>,
): Array<{ group: ProjectGroup; box: GroupBox; members: BlockInstance[] }> {
  const result: Array<{ group: ProjectGroup; box: GroupBox; members: BlockInstance[] }> = []
  for (const group of groups) {
    const members = blocks.filter((block) => block.group === group.id)
    if (members.length === 0) {
      continue
    }
    let minX = Number.POSITIVE_INFINITY
    let minY = Number.POSITIVE_INFINITY
    let maxX = Number.NEGATIVE_INFINITY
    let maxY = Number.NEGATIVE_INFINITY
    for (const block of members) {
      const size = sizes?.get(block.id)
      const width = size?.width ?? NODE_WIDTH
      const height = size?.height ?? NODE_HEIGHT
      minX = Math.min(minX, block.position.x)
      minY = Math.min(minY, block.position.y)
      maxX = Math.max(maxX, block.position.x + width)
      maxY = Math.max(maxY, block.position.y + height)
    }
    result.push({
      group,
      members,
      box: {
        left: minX - PADDING_X,
        top: minY - PADDING_TOP,
        right: maxX + PADDING_X,
        bottom: maxY + PADDING_BOTTOM,
      },
    })
  }
  return result
}
