import type { Project } from '../schema/project'
import { expandProject } from './expand'

export interface BlockParamsUpdate {
  blockId: string
  params: Record<string, unknown>
}

export interface BlockInputValuesUpdate {
  blockId: string
  inputValues: Record<string, number>
}

export interface FunctionInstanceInitUpdate {
  moduleId: string
  instanceId: string
  initArgs: Record<string, unknown> | null
}

export interface IncrementalProjectUpdates {
  blockParams: BlockParamsUpdate[]
  blockInputValues: BlockInputValuesUpdate[]
  functionInstances: FunctionInstanceInitUpdate[]
}

function sameJson(left: unknown, right: unknown): boolean {
  return JSON.stringify(left) === JSON.stringify(right)
}

function functionInstanceKey(moduleId: string, instanceId: string): string {
  return `${moduleId}\u0000${instanceId}`
}

/**
 * 计算同结构工程之间可增量下发的参数更新（不重新编译、不重置 tick）：
 * - 顶层块 / 组件实例参数与输入设定值；
 * - 函数对象实例的 init 参数（由运行时按实例重新初始化）；
 * - 组件定义内部块的参数与输入设定值（通过展开后的运行时块 id 下发）。
 */
export function collectIncrementalUpdates(
  previous: Project,
  next: Project,
): IncrementalProjectUpdates {
  const blockParams: BlockParamsUpdate[] = []
  const blockInputValues: BlockInputValuesUpdate[] = []
  const functionInstances: FunctionInstanceInitUpdate[] = []

  const previousBlocks = new Map(previous.blocks.map((block) => [block.id, block]))
  for (const block of next.blocks) {
    const previousBlock = previousBlocks.get(block.id)
    if (!previousBlock) {
      continue
    }
    if (!sameJson(previousBlock.params, block.params)) {
      blockParams.push({ blockId: block.id, params: block.params })
    }
    if (!sameJson(previousBlock.inputValues ?? {}, block.inputValues ?? {})) {
      blockInputValues.push({ blockId: block.id, inputValues: block.inputValues ?? {} })
    }
  }

  const previousInstances = new Map(
    (previous.functionInstances ?? []).map((entry) => [
      functionInstanceKey(entry.moduleId, entry.id),
      entry,
    ]),
  )
  const nextInstances = new Map(
    (next.functionInstances ?? []).map((entry) => [
      functionInstanceKey(entry.moduleId, entry.id),
      entry,
    ]),
  )
  for (const [key, entry] of nextInstances) {
    const previousEntry = previousInstances.get(key)
    if (!previousEntry || !sameJson(previousEntry.initArgs ?? {}, entry.initArgs ?? {})) {
      functionInstances.push({
        moduleId: entry.moduleId,
        instanceId: entry.id,
        initArgs: entry.initArgs ?? {},
      })
    }
  }
  for (const [key, entry] of previousInstances) {
    if (!nextInstances.has(key)) {
      functionInstances.push({
        moduleId: entry.moduleId,
        instanceId: entry.id,
        initArgs: null,
      })
    }
  }

  if (!sameJson(previous.components, next.components)) {
    try {
      const previousExpanded = expandProject(previous)
      const nextExpanded = expandProject(next)
      const previousExpandedBlocks = new Map(
        previousExpanded.blocks.map((block) => [block.id, block]),
      )
      for (const expandedBlock of nextExpanded.blocks) {
        if (!expandedBlock.id.includes('::')) {
          continue
        }
        const previousBlock = previousExpandedBlocks.get(expandedBlock.id)
        if (!previousBlock) {
          continue
        }
        if (!sameJson(previousBlock.params, expandedBlock.params)) {
          blockParams.push({ blockId: expandedBlock.id, params: expandedBlock.params })
        }
        if (!sameJson(previousBlock.inputValues ?? {}, expandedBlock.inputValues ?? {})) {
          blockInputValues.push({
            blockId: expandedBlock.id,
            inputValues: expandedBlock.inputValues ?? {},
          })
        }
      }
    } catch {
      // 展开失败会由编译 / 校验阶段报告；此处不阻碍其余参数同步
    }
  }

  return { blockParams, blockInputValues, functionInstances }
}
