import { paramNumber } from '../params'
import { blockShell, type BlockContext, type RuntimeBlock, type StepArgs } from '../runtime'

export function createIntegratorBlock(ctx: BlockContext): RuntimeBlock {
  const block = blockShell(ctx)
  let value = 0

  const blockImpl: RuntimeBlock = {
    ...block,
    continuous: true,
    reset: () => {
      value = paramNumber(blockImpl.params, 'initial', 0)
      blockImpl.outputValues[0] = value
      blockImpl.initialOutputs[0] = value
    },
    step: ({ dt, inputs }: StepArgs) => {
      value += inputs[0] * dt
      blockImpl.outputValues[0] = value
    },
  }

  return blockImpl
}

export function createMultiplyBlock(ctx: BlockContext): RuntimeBlock {
  const block = blockShell(ctx)

  return {
    ...block,
    reset: () => {
      block.outputValues[0] = 0
      block.initialOutputs[0] = 0
    },
    step: ({ inputs }: StepArgs) => {
      block.outputValues[0] = inputs[0] * inputs[1]
    },
  }
}

export function createDivideBlock(ctx: BlockContext): RuntimeBlock {
  const block = blockShell(ctx)

  return {
    ...block,
    reset: () => {
      block.outputValues[0] = 0
      block.initialOutputs[0] = 0
    },
    step: ({ inputs }: StepArgs) => {
      block.outputValues[0] = inputs[1] === 0 ? 0 : inputs[0] / inputs[1]
    },
  }
}

export function createSaturationBlock(ctx: BlockContext): RuntimeBlock {
  const block = blockShell(ctx)

  const blockImpl: RuntimeBlock = {
    ...block,
    reset: () => {
      blockImpl.outputValues[0] = 0
      blockImpl.initialOutputs[0] = 0
    },
    step: ({ inputs }: StepArgs) => {
      const minimum = paramNumber(blockImpl.params, 'min', -1)
      const maximum = paramNumber(blockImpl.params, 'max', 1)
      blockImpl.outputValues[0] = Math.min(maximum, Math.max(minimum, inputs[0]))
    },
  }

  return blockImpl
}

export function createUnitDelayBlock(ctx: BlockContext): RuntimeBlock {
  const block = blockShell(ctx)
  let state = paramNumber(ctx.params, 'initial', 0)

  const blockImpl: RuntimeBlock = {
    ...block,
    continuous: true,
    reset: () => {
      state = paramNumber(blockImpl.params, 'initial', 0)
      blockImpl.outputValues[0] = state
      blockImpl.initialOutputs[0] = state
    },
    step: () => {
      blockImpl.outputValues[0] = state
    },
    endTick: () => {
      state = blockImpl.inputValues[0]
    },
  }

  return blockImpl
}
