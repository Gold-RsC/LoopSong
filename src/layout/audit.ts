import { COMPONENT_INPUT_TYPE, COMPONENT_OUTPUT_TYPE } from '../components/definitions'
import { COMPONENT_TRIGGER_PORT_ID } from '../components/definitions'
import {
  isFlatModeEnabled,
  type BlockInstance,
  type ComponentDefinition,
  type Connection,
  type FunctionModuleDefinition,
  type Project,
} from '../schema/project'
import { estimateBlockSize } from './blockSize'

export type LayoutIssueKind = 'overlap' | 'too-close' | 'input-direction' | 'output-direction'

export interface LayoutIssue {
  graph: string
  kind: LayoutIssueKind
  blockIds: string[]
  message: string
}

export interface LayoutAuditOptions {
  /** 节点宽度；默认使用画布真实节点宽度。 */
  width?: number
  /** 节点高度；默认使用实测最大节点高度。 */
  height?: number
  /** 两个节点边缘的最小间隔。 */
  minGap?: number
  /** 用于解析以扁平模式展现的组件框尺寸（含嵌套组件）。 */
  components?: ComponentDefinition[]
  /** 用于解析函数调用节点尺寸。 */
  functionModules?: FunctionModuleDefinition[]
  /** 组件是否以扁平模式展开并按展开框估算尺寸。 */
  flatMode?: boolean
}

const DEFAULT_OPTIONS = {
  minGap: 16,
}

interface Box {
  id: string
  x: number
  y: number
  width: number
  height: number
}

function boxesOf(
  blocks: BlockInstance[],
  connections: Connection[],
  options: LayoutAuditOptions,
  components: ComponentDefinition[],
  functionModules: FunctionModuleDefinition[],
): Box[] {
  const triggeredIds = new Set(
    connections
      .filter((connection) => connection.to.port === COMPONENT_TRIGGER_PORT_ID)
      .map((connection) => connection.to.blockId),
  )
  return blocks.map((block) => {
    const estimate = estimateBlockSize(block, components, {
      includeDone: triggeredIds.has(block.id),
      functionModules,
      flatMode: options.flatMode,
    })
    return {
      id: block.id,
      x: block.position.x,
      y: block.position.y,
      width: options.width ?? estimate.width,
      height: options.height ?? estimate.height,
    }
  })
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
): LayoutIssue[] {
  const components = options.components ?? []
  const functionModules = options.functionModules ?? []
  const merged = { minGap: options.minGap ?? DEFAULT_OPTIONS.minGap }
  const issues: LayoutIssue[] = []
  const boxes = boxesOf(blocks, connections, options, components, functionModules)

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

  return issues
}

export function auditProjectLayout(
  project: Project,
  options: LayoutAuditOptions = {},
): LayoutIssue[] {
  const auditOptions = {
    ...options,
    components: project.components,
    functionModules: project.functionModules ?? [],
    flatMode: options.flatMode ?? isFlatModeEnabled(project),
  }
  const issues = auditGraphLayout(
    project.blocks,
    project.connections,
    `工程「${project.meta.name}」`,
    auditOptions,
  )
  for (const component of project.components) {
    issues.push(
      ...auditGraphLayout(
        component.blocks,
        component.connections,
        `组件「${component.name}」`,
        auditOptions,
      ),
    )
  }
  return issues
}

export function auditComponentLayout(
  component: ComponentDefinition,
  options: LayoutAuditOptions = {},
): LayoutIssue[] {
  return auditGraphLayout(component.blocks, component.connections, `组件「${component.name}」`, {
    ...options,
    components: options.components ?? [component],
    flatMode: options.flatMode ?? false,
  })
}

export function formatLayoutIssue(issue: LayoutIssue): string {
  return `[${issue.graph}] ${issue.message}`
}
