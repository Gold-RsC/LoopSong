import { getFunctionDefinitionFromBlock, FUNCTION_BLOCK_TYPE } from '../../functions/definitions'
import type { FunctionDefinition } from '../../functions/types'
import { COMPONENT_DONE_PORT_ID } from '../../schema/ports'
import { blockShell, type BlockContext, type RuntimeBlock, type StepArgs } from '../runtime'

type UserFunction = (context: Record<string, unknown>) => unknown

interface FunctionExports {
  init?: UserFunction
  update?: UserFunction
  reset?: UserFunction
  trigger?: UserFunction
}

function loadImplementation(definition: FunctionDefinition): FunctionExports {
  const moduleObject: { exports: Record<string, unknown> } = { exports: {} }
  let returned: unknown
  try {
    const factory = new Function('module', 'exports', definition.implementation)
    returned = factory(moduleObject, moduleObject.exports)
  } catch (error) {
    throw new Error(
      `函数「${definition.name}」实现解析失败：${
        error instanceof Error ? error.message : String(error)
      }`,
      { cause: error },
    )
  }
  const exported =
    returned && typeof returned === 'object' && !Array.isArray(returned)
      ? (returned as Record<string, unknown>)
      : moduleObject.exports
  const pick = (name: string | undefined): UserFunction | undefined => {
    if (!name) {
      return undefined
    }
    const value = exported[name]
    if (typeof value !== 'function') {
      throw new Error(`函数「${definition.name}」找不到绑定函数 ${name}`)
    }
    return value as UserFunction
  }
  return {
    init: pick(definition.bindings.init),
    update: pick(definition.bindings.update),
    reset: pick(definition.bindings.reset),
    trigger: pick(definition.bindings.trigger),
  }
}

function applyOutputs(
  block: Pick<RuntimeBlock, 'outputValues'>,
  outputIds: string[],
  result: unknown,
): void {
  if (result === undefined || result === null) {
    return
  }
  if (Array.isArray(result)) {
    for (let index = 0; index < outputIds.length; index += 1) {
      const value = result[index]
      if (value !== undefined) {
        block.outputValues[index] = Number(value)
      }
    }
    return
  }
  if (typeof result === 'object') {
    const values = result as Record<string, unknown>
    for (let index = 0; index < outputIds.length; index += 1) {
      const value = values[outputIds[index]]
      if (value !== undefined) {
        block.outputValues[index] = Number(value)
      }
    }
    return
  }
  if (outputIds.length === 1) {
    block.outputValues[0] = Number(result)
  }
}

export function createUserFunctionBlock(ctx: BlockContext): RuntimeBlock {
  const block = blockShell(ctx)
  const definition = getFunctionDefinitionFromBlock({
    id: ctx.id,
    type: FUNCTION_BLOCK_TYPE,
    name: ctx.name,
    position: { x: 0, y: 0 },
    params: ctx.params,
  })
  if (!definition) {
    throw new Error(`函数元件「${ctx.name}」缺少有效的函数定义`)
  }
  const functions = loadImplementation(definition)
  if (!functions.update) {
    throw new Error(`函数元件「${ctx.name}」必须绑定 Update 函数`)
  }

  const inputIds = ctx.inputs.map((port) => port.id)
  // 系统输出 __done 由 Simulation 统一写入，不计入用户函数返回值映射。
  const dataOutputs = ctx.outputs
    .map((port, index) => ({ port, index }))
    .filter((entry) => entry.port.id !== COMPONENT_DONE_PORT_ID)
  const outputIds = dataOutputs.map((entry) => entry.port.id)
  const triggerOutputIndices = dataOutputs
    .filter((entry) => entry.port.kind === 'trigger')
    .map((entry) => entry.index)
  let state: Record<string, unknown> = {}
  let initialized = false

  const invoke = (
    phase: string,
    fn: UserFunction | undefined,
    context: Record<string, unknown>,
  ): unknown => {
    if (!fn) {
      return undefined
    }
    try {
      return fn(context)
    } catch (error) {
      throw new Error(
        `函数「${definition.name}」${phase} 执行失败（tick ${context.tick}）：${
          error instanceof Error ? error.message : String(error)
        }`,
        { cause: error },
      )
    }
  }

  const makeContext = (args: StepArgs): Record<string, unknown> => {
    const inputs: Record<string, number> = {}
    for (let index = 0; index < inputIds.length; index += 1) {
      inputs[inputIds[index]] = args.inputs[index] ?? 0
    }
    const outputs: Record<string, number> = {}
    for (let index = 0; index < outputIds.length; index += 1) {
      outputs[outputIds[index]] = block.outputValues[index]
    }
    const params: Record<string, unknown> = { ...ctx.params }
    delete params.functionDefinition
    return {
      state,
      params,
      inputs,
      outputs,
      tick: args.tick,
      time: args.time,
      dt: args.dt,
      tickRate: args.tickRate,
    }
  }

  const syncState = (context: Record<string, unknown>): void => {
    if (context.state && typeof context.state === 'object') {
      state = context.state as Record<string, unknown>
    }
  }

  const applyTriggerResult = (result: unknown): void => {
    if (typeof result === 'boolean' || typeof result === 'number') {
      if (triggerOutputIndices.length === 1) {
        block.outputValues[triggerOutputIndices[0]] = Number(result)
      }
      return
    }
    applyOutputs(block, outputIds, result)
  }

  const callReset = (): void => {
    state = {}
    initialized = false
    block.outputValues.fill(0)
    block.initialOutputs.fill(0)
    if (!functions.reset) {
      return
    }
    const zeroInputs = new Float64Array(inputIds.length)
    const context = makeContext({
      tick: 0,
      time: 0,
      dt: 1 / ctx.tickRate,
      tickRate: ctx.tickRate,
      inputs: zeroInputs,
      connected: new Array(inputIds.length).fill(false),
    })
    const result = invoke('Reset', functions.reset, context)
    syncState(context)
    applyOutputs(block, outputIds, result)
    block.initialOutputs.set(block.outputValues)
  }

  return {
    ...block,
    reset: callReset,
    step: (args) => {
      const context = makeContext(args)
      if (!initialized) {
        const result = invoke('Init', functions.init, context)
        syncState(context)
        applyOutputs(block, outputIds, result)
        initialized = true
      }
      const result = invoke('Update', functions.update, context)
      syncState(context)
      applyOutputs(block, outputIds, result)
      if (functions.trigger) {
        const triggerContext = makeContext(args)
        const triggerResult = invoke('Trigger', functions.trigger, triggerContext)
        syncState(triggerContext)
        applyTriggerResult(triggerResult)
      }
    },
  }
}
