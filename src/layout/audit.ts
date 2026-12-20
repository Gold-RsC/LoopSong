import { COMPONENT_INPUT_TYPE, COMPONENT_OUTPUT_TYPE } from '../components/definitions'
import type {
  BlockInstance,
  ComponentDefinition,
  Connection,
  Project,
  ProjectGroup,
} from '../schema/project'
import { auditGroupLayout } from './groups'
import { NODE_HEIGHT, NODE_WIDTH } from './positions'

export type LayoutIssueKind =
  | 'overlap'
  | 'too-close'
  | 'input-direction'
  | 'output-direction'
  | 'group-overlap'
  | 'group-block-overlap'

export interface LayoutIssue {
  graph: string
  kind: LayoutIssueKind
  blockIds: string[]
  groupIds?: string[]
  message: string
}

export interface LayoutAuditOptions {
  /** 节点宽度；默认使用画布真实节点宽度。 */
  width?: number
  /** 节点高度；默认使用实测最大节点高度。 */
  height?: number
  /** 两个节点边缘的最小间隔。 */
  minGap?: number
}

const DEFAULT_OPTIONS: Required<LayoutAuditOptions> = {
  width: NODE_WIDTH,
  height: NODE_HEIGHT,
  minGap: 16,
}

interface Box {
  id: string
  x: number
  y: number
  width: number
  height: number
}

function boxesOf(blocks: BlockInstance[], options: Required<LayoutAuditOptions>): Box[] {
  return blocks.map((block) => ({
    id: block.id,
    x: block.position.x,
    y: block.position.y,
    width: options.width,
    height: options.height,
  }))
}

function overlapArea(a: Box, b: Box, gap: number): { x: number; y: number } {
  return {
    x: Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x) + gap,
    y: Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y) + gap,
  }
}

export function auditGraphLayout(
  blocks: BlockInstance[],
  connections: Connection[],
  graph: string,
  options: LayoutAuditOptions = {},
  groups: ProjectGroup[] = [],
): LayoutIssue[] {
  const merged = { ...DEFAULT_OPTIONS, ...options }
  const issues: LayoutIssue[] = []
  const boxes = boxesOf(blocks, merged)

  for (let left = 0; left < boxes.length; left += 1) {
    for (let right = left + 1; right < boxes.length; right += 1) {
      const a = boxes[left]
      const b = boxes[right]
      const raw = overlapArea(a, b, 0)
      if (raw.x > 0 && raw.y > 0) {
        issues.push({
          graph,
          kind: 'overlap',
          blockIds: [a.id, b.id],
          message: `「${a.id}」与「${b.id}」的节点位置重叠`,
        })
        continue
      }
      const padded = overlapArea(a, b, merged.minGap)
      if (padded.x > 0 && padded.y > 0) {
        issues.push({
          graph,
          kind: 'too-close',
          blockIds: [a.id, b.id],
          message: `「${a.id}」与「${b.id}」的节点间距小于 ${merged.minGap}px`,
        })
      }
    }
  }

  const byId = new Map(blocks.map((block) => [block.id, block]))
  for (const connection of connections) {
    const source = byId.get(connection.from.blockId)
    const target = byId.get(connection.to.blockId)
    if (!source || !target) {
      continue
    }
    if (source.type === COMPONENT_INPUT_TYPE && source.position.x >= target.position.x) {
      issues.push({
        graph,
        kind: 'input-direction',
        blockIds: [source.id, target.id],
        message: `组件输入接口「${source.name}」应位于其下游块「${target.name}」左侧`,
      })
    }
    if (target.type === COMPONENT_OUTPUT_TYPE && source.position.x >= target.position.x) {
      issues.push({
        graph,
        kind: 'output-direction',
        blockIds: [source.id, target.id],
        message: `组件输出接口「${target.name}」应位于其上游块「${source.name}」右侧`,
      })
    }
  }

  if (groups.length > 0) {
    const sizes = new Map(
      blocks.map((block) => [block.id, { width: merged.width, height: merged.height }]),
    )
    for (const groupIssue of auditGroupLayout(groups, blocks, sizes)) {
      issues.push({
        graph,
        kind: groupIssue.kind,
        blockIds: groupIssue.blockIds,
        groupIds: groupIssue.groupIds,
        message: groupIssue.message,
      })
    }
  }

  return issues
}

export function auditProjectLayout(
  project: Project,
  options: LayoutAuditOptions = {},
): LayoutIssue[] {
  const issues = auditGraphLayout(
    project.blocks,
    project.connections,
    `工程「${project.meta.name}」`,
    options,
    project.groups ?? [],
  )
  for (const component of project.components) {
    issues.push(
      ...auditGraphLayout(
        component.blocks,
        component.connections,
        `组件「${component.name}」`,
        options,
        component.groups ?? [],
      ),
    )
  }
  return issues
}

export function auditComponentLayout(
  component: ComponentDefinition,
  options: LayoutAuditOptions = {},
): LayoutIssue[] {
  return auditGraphLayout(
    component.blocks,
    component.connections,
    `组件「${component.name}」`,
    options,
    component.groups ?? [],
  )
}

export function formatLayoutIssue(issue: LayoutIssue): string {
  return `[${issue.graph}] ${issue.message}`
}
