import { getBlockDefinition, resolveParams } from '../blocks/catalog'
import type { Project } from '../schema/project'
import { hasErrors, validateProject, type ValidationIssue } from '../schema/validate'
import { createRuntimeBlock } from './blocks/factory'
import type { RuntimeBlock } from './runtime'
import { Simulation } from './simulation'

export interface Compilation {
  simulation: Simulation | null
  issues: ValidationIssue[]
}

export function compileProject(project: Project): Compilation {
  const issues = validateProject(project)
  if (hasErrors(issues)) {
    return { simulation: null, issues }
  }

  const outputIndex = new Map<string, number>()
  let signalCount = 0
  for (const block of project.blocks) {
    const definition = getBlockDefinition(block.type)
    if (!definition) {
      continue
    }
    for (const port of definition.outputs) {
      outputIndex.set(`${block.id}:${port.id}`, signalCount)
      signalCount += 1
    }
  }

  const incoming = new Map<string, { blockId: string; port: string }>()
  for (const connection of project.connections) {
    incoming.set(`${connection.to.blockId}:${connection.to.port}`, connection.from)
  }

  const runtimeBlocks: RuntimeBlock[] = []
  for (const block of project.blocks) {
    const definition = getBlockDefinition(block.type)
    if (!definition) {
      issues.push({
        severity: 'error',
        message: `未知元件类型「${block.type}」`,
        blockId: block.id,
      })
      continue
    }

    const connected = definition.inputs.map((port) => incoming.has(`${block.id}:${port.id}`))

    let runtime: RuntimeBlock
    try {
      runtime = createRuntimeBlock({
        id: block.id,
        type: block.type,
        name: block.name,
        params: resolveParams(definition, block.params),
        trigger: block.trigger,
        tickRate: project.global.tickRate,
        inputs: definition.inputs,
        outputs: definition.outputs,
        connected,
      })
    } catch (error) {
      issues.push({
        severity: 'error',
        message: error instanceof Error ? error.message : '元件创建失败',
        blockId: block.id,
      })
      continue
    }

    if (runtime.continuous) {
      runtime.trigger = { ...runtime.trigger, period: 1, offset: 0 }
    }

    for (let index = 0; index < definition.inputs.length; index += 1) {
      const port = definition.inputs[index]
      const source = incoming.get(`${block.id}:${port.id}`)
      const sourceIndex = source ? outputIndex.get(`${source.blockId}:${source.port}`) : undefined
      runtime.inputSources[index] = sourceIndex ?? -1
    }

    for (let index = 0; index < definition.outputs.length; index += 1) {
      const port = definition.outputs[index]
      runtime.outputOffsets[index] = outputIndex.get(`${block.id}:${port.id}`) ?? -1
    }

    runtimeBlocks.push(runtime)
  }

  if (hasErrors(issues)) {
    return { simulation: null, issues }
  }

  return {
    simulation: new Simulation(runtimeBlocks, project.global.tickRate),
    issues,
  }
}
