import { COMPONENT_TRIGGER_PORT_ID } from '../../schema/ports'
import { blockShell, type BlockContext, type RuntimeBlock } from '../runtime'

function applyResult(outputValues: Float64Array, outputIds: string[], result: unknown): void {
  if (result === undefined || result === null) {
    return
  }
  if (Array.isArray(result)) {
    for (let index = 0; index < outputIds.length; index += 1) {
      const value = result[index]
      if (value !== undefined && value !== null) {
        outputValues[index] = Number(value)
      }
    }
    return
  }
  if (typeof result === 'object') {
    const values = result as Record<string, unknown>
    for (let index = 0; index < outputIds.length; index += 1) {
      const id = outputIds[index]
      if (Object.prototype.hasOwnProperty.call(values, id)) {
        const value = values[id]
        if (value !== undefined && value !== null) {
          outputValues[index] = Number(value)
        }
      }
    }
    return
  }
  if (outputIds.length === 1) {
    outputValues[0] = Number(result)
  }
}

export function createFunctionCallBlock(ctx: BlockContext): RuntimeBlock {
  const block = blockShell(ctx)
  const host = ctx.functionHost
  if (!host) {
    throw new Error('函数调用块缺少对象模块运行时')
  }
  const moduleId = typeof ctx.params.moduleId === 'string' ? ctx.params.moduleId : ''
  const methodName = typeof ctx.params.method === 'string' ? ctx.params.method : ''
  const instanceId =
    typeof ctx.params.instanceId === 'string' && ctx.params.instanceId.trim() !== ''
      ? ctx.params.instanceId
      : 'default'
  if (!moduleId || !methodName) {
    throw new Error('函数调用块缺少 moduleId 或方法名')
  }
  const scope = ctx.id.includes('::') ? ctx.id.slice(0, ctx.id.lastIndexOf('::')) : ''
  const instanceKey = `${scope}\u0000${moduleId}\u0000${instanceId}`
  const argIndices: number[] = []
  ctx.inputs.forEach((port, index) => {
    if (port.id !== COMPONENT_TRIGGER_PORT_ID) {
      argIndices.push(index)
    }
  })
  const outputIds = ctx.outputs.map((port) => port.id)

  const blockImpl: RuntimeBlock = {
    ...block,
    reset: () => {
      blockImpl.outputValues.fill(0)
      blockImpl.initialOutputs.fill(0)
      host.ensureInstance(instanceKey, moduleId, instanceId)
    },
    step: ({ inputs }) => {
      const args = argIndices.map((index) => inputs[index] ?? 0)
      const result = host.callMethod(instanceKey, moduleId, instanceId, methodName, args)
      applyResult(blockImpl.outputValues, outputIds, result)
    },
  }

  return blockImpl
}
