import type { BlockInstance, Connection } from '../schema/project'

export interface ComplexityReport {
  blockCount: number
  feedbackEdges: number
  cyclicComponents: number
}

export interface ReadabilityIssue {
  graph: string
  blockIds?: string[]
  message: string
}

const CONTROLLER_INTERNAL_TYPES = new Set(['pOnly', 'pi', 'pd', 'pid', 'pr', 'qpr'])

/**
 * 统计一张图的复杂度。反馈边指同一强连通分量内部的连线，
 * 也就是会参与闭环的边；纯前馈连线不计入。
 */
export function analyzeComplexity(
  blocks: BlockInstance[],
  connections: Connection[],
): ComplexityReport {
  const ids = blocks.map((block) => block.id)
  const outgoing = new Map<string, string[]>(ids.map((id) => [id, []]))
  for (const connection of connections) {
    outgoing.get(connection.from.blockId)?.push(connection.to.blockId)
  }

  let nextIndex = 0
  const index = new Map<string, number>()
  const low = new Map<string, number>()
  const stack: string[] = []
  const onStack = new Set<string>()
  const component = new Map<string, number>()
  const components: string[][] = []

  const strongConnect = (id: string): void => {
    index.set(id, nextIndex)
    low.set(id, nextIndex)
    nextIndex += 1
    stack.push(id)
    onStack.add(id)
    for (const target of outgoing.get(id) ?? []) {
      if (!index.has(target)) {
        strongConnect(target)
        low.set(id, Math.min(low.get(id)!, low.get(target)!))
      } else if (onStack.has(target)) {
        low.set(id, Math.min(low.get(id)!, index.get(target)!))
      }
    }
    if (low.get(id) === index.get(id)) {
      const componentId = components.length
      const members: string[] = []
      let member: string | undefined
      do {
        member = stack.pop()
        if (member) {
          onStack.delete(member)
          component.set(member, componentId)
          members.push(member)
        }
      } while (member && member !== id)
      components.push(members)
    }
  }

  for (const id of ids) {
    if (!index.has(id)) {
      strongConnect(id)
    }
  }

  let feedbackEdges = 0
  for (const connection of connections) {
    if (component.get(connection.from.blockId) === component.get(connection.to.blockId)) {
      feedbackEdges += 1
    }
  }

  return {
    blockCount: blocks.length,
    feedbackEdges,
    cyclicComponents: components.filter((members) => members.length > 1).length,
  }
}

/**
 * 可读性规范针对 AI 生成的工程层级 / 控制组合层级。
 * 组件库内部是叶子算法实现，天然可能超过 12 块；
 * 只要它作为组件封装、接口语义清晰、布局通过检查即可，不在这里判失败。
 */
export function auditCompositionReadability(
  graph: string,
  blocks: BlockInstance[],
  connections: Connection[],
  limits = { blockCount: 12, cyclicComponents: 2 },
): ReadabilityIssue[] {
  const issues: ReadabilityIssue[] = []
  const complexity = analyzeComplexity(blocks, connections)
  if (complexity.blockCount > limits.blockCount) {
    issues.push({
      graph,
      message: `块数 ${complexity.blockCount} 超过 ${limits.blockCount}，必须封装为组件`,
    })
  }
  if (complexity.cyclicComponents > limits.cyclicComponents) {
    issues.push({
      graph,
      message: `闭环子系统 ${complexity.cyclicComponents} 个超过 ${limits.cyclicComponents}，必须整环封装为子系统`,
    })
  }
  for (const block of blocks) {
    if (CONTROLLER_INTERNAL_TYPES.has(block.type)) {
      issues.push({
        graph,
        blockIds: [block.id],
        message: `顶层出现原生控制器内部块「${block.name}」，必须改为控制器组件`,
      })
    }
  }
  return issues
}
