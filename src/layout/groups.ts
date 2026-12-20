import type { BlockInstance, ProjectGroup } from '../schema/project'
import { NODE_HEIGHT, NODE_WIDTH } from './positions'

export interface GroupBox {
  left: number
  top: number
  right: number
  bottom: number
}

export interface GroupBounds {
  group: ProjectGroup
  box: GroupBox
  members: BlockInstance[]
}

export interface GroupLayoutIssue {
  kind: 'group-overlap' | 'group-block-overlap'
  groupIds: string[]
  blockIds: string[]
  message: string
}

export const GROUP_PADDING_X = 26
export const GROUP_PADDING_TOP = 46
export const GROUP_PADDING_BOTTOM = 26

type SizeLookup = ReadonlyMap<string, { width?: number; height?: number }>

function blockRect(
  block: BlockInstance,
  sizes?: SizeLookup,
): { left: number; top: number; right: number; bottom: number } {
  const size = sizes?.get(block.id)
  const width = size?.width ?? NODE_WIDTH
  const height = size?.height ?? NODE_HEIGHT
  return {
    left: block.position.x,
    top: block.position.y,
    right: block.position.x + width,
    bottom: block.position.y + height,
  }
}

export function computeGroupBounds(
  groups: ProjectGroup[],
  blocks: BlockInstance[],
  sizes?: SizeLookup,
): GroupBounds[] {
  const result: GroupBounds[] = []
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
      const rect = blockRect(block, sizes)
      minX = Math.min(minX, rect.left)
      minY = Math.min(minY, rect.top)
      maxX = Math.max(maxX, rect.right)
      maxY = Math.max(maxY, rect.bottom)
    }
    result.push({
      group,
      members,
      box: {
        left: minX - GROUP_PADDING_X,
        top: minY - GROUP_PADDING_TOP,
        right: maxX + GROUP_PADDING_X,
        bottom: maxY + GROUP_PADDING_BOTTOM,
      },
    })
  }
  return result
}

export function boxesOverlap(
  a: { left: number; top: number; right: number; bottom: number },
  b: { left: number; top: number; right: number; bottom: number },
): boolean {
  return (
    Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0 &&
    Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0
  )
}

/**
 * 分组区域约束：
 * - 分组包围盒不得与任何未属于该分组的元件重叠；
 * - 两个分组包围盒不得互相重叠。
 */
export function auditGroupLayout(
  groups: ProjectGroup[],
  blocks: BlockInstance[],
  sizes?: SizeLookup,
): GroupLayoutIssue[] {
  const issues: GroupLayoutIssue[] = []
  const bounds = computeGroupBounds(groups, blocks, sizes)
  for (const { group, box, members } of bounds) {
    const memberIds = new Set(members.map((member) => member.id))
    for (const block of blocks) {
      if (memberIds.has(block.id)) {
        continue
      }
      if (boxesOverlap(box, blockRect(block, sizes))) {
        issues.push({
          kind: 'group-block-overlap',
          groupIds: [group.id],
          blockIds: [block.id],
          message: `分组「${group.label}」区域与未属于该分组的元件「${block.name}」（${block.id}）重叠`,
        })
      }
    }
  }
  for (let left = 0; left < bounds.length; left += 1) {
    for (let right = left + 1; right < bounds.length; right += 1) {
      const a = bounds[left]
      const b = bounds[right]
      if (boxesOverlap(a.box, b.box)) {
        issues.push({
          kind: 'group-overlap',
          groupIds: [a.group.id, b.group.id],
          blockIds: [],
          message: `分组「${a.group.label}」与分组「${b.group.label}」区域重叠`,
        })
      }
    }
  }
  return issues
}
