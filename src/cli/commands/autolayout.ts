/** 命令层：check autolayout 自动布局并写出工程。 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { hydrateBuiltinProject } from '../../components/hydrate'
import { computeAutoLayout } from '../../layout/autoLayout'
import {
  decodeProject,
  encodeProject,
  isFlatModeEnabled,
  ProjectFormatError,
} from '../../schema/project'
import type { CliOptions } from '../options/types'

function writeProjectFile(path: string, content: string): boolean {
  try {
    mkdirSync(dirname(resolve(path)), { recursive: true })
    writeFileSync(path, content, 'utf8')
    return true
  } catch (error) {
    console.error(`写入工程失败：${error instanceof Error ? error.message : String(error)}`)
    return false
  }
}

export function runAutoLayoutMode(options: CliOptions): number {
  let original
  try {
    const text = readFileSync(resolve(options.projectPath), 'utf8')
    original = decodeProject(text)
    hydrateBuiltinProject(original)
  } catch (error) {
    if (error instanceof ProjectFormatError) {
      console.error(`工程格式错误：${error.issues.join('；')}`)
    } else {
      console.error(`读取工程失败：${error instanceof Error ? error.message : String(error)}`)
    }
    return 1
  }

  const hydrated = hydrateBuiltinProject(original)
  const flatMode = isFlatModeEnabled(original)
  const functionModules = hydrated.functionModules ?? []
  const workingComponents = structuredClone(hydrated.components)
  const workingById = new Map(workingComponents.map((component) => [component.id, component]))
  const customComponents = new Map(
    original.components.map((component) => [component.id, component]),
  )

  // 先自底向上排布自定义组件内部图：外层扁平模式组件的展开框尺寸依赖内部块的最终位置。
  const laidOutComponents = new Set<string>()
  const layoutComponent = (componentId: string, stack: Set<string>): void => {
    if (laidOutComponents.has(componentId) || stack.has(componentId)) {
      return
    }
    const working = workingById.get(componentId)
    const target = customComponents.get(componentId)
    if (!working || !target) {
      return
    }
    stack.add(componentId)
    for (const block of working.blocks) {
      if (block.type === 'component' && typeof block.params.componentId === 'string') {
        layoutComponent(block.params.componentId, stack)
      }
    }
    const positions = computeAutoLayout(
      working.blocks,
      working.connections,
      workingComponents,
      functionModules,
      { flatMode },
    )
    for (const block of working.blocks) {
      const position = positions.get(block.id)
      if (position) {
        block.position = { ...position }
      }
    }
    for (const block of target.blocks) {
      const sourceBlock = working.blocks.find((candidate) => candidate.id === block.id)
      if (sourceBlock) {
        block.position = { ...sourceBlock.position }
      }
    }
    stack.delete(componentId)
    laidOutComponents.add(componentId)
  }
  for (const component of original.components) {
    layoutComponent(component.id, new Set())
  }

  const topPositions = computeAutoLayout(
    hydrated.blocks,
    hydrated.connections,
    workingComponents,
    functionModules,
    { flatMode },
  )
  for (const block of original.blocks) {
    const position = topPositions.get(block.id)
    if (position) {
      block.position = { ...position }
    }
  }

  const output = `${encodeProject(original)}\n`
  if (options.autolayoutOut) {
    if (!writeProjectFile(options.autolayoutOut, output)) {
      return 1
    }
    if (!options.quiet) {
      console.log(`工程：${resolve(options.autolayoutOut)}`)
    }
    return 0
  }
  if (options.autolayoutWrite) {
    if (!writeProjectFile(options.projectPath, output)) {
      return 1
    }
    if (!options.quiet) {
      console.log(`已更新：${resolve(options.projectPath)}`)
    }
    return 0
  }
  console.log(output.trimEnd())
  return 0
}
