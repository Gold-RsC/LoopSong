import { paramNumber, paramString } from '../params'
import { blockShell, type BlockContext, type RuntimeBlock } from '../runtime'

const TWO_PI = Math.PI * 2

function wrapAngle(angle: number): number {
  return ((angle % TWO_PI) + TWO_PI) % TWO_PI
}

export function createSinCosBlock(ctx: BlockContext): RuntimeBlock {
  const block = blockShell(ctx)

  return {
    ...block,
    continuous: true,
    reset: () => {
      block.outputValues.fill(0)
      block.initialOutputs.fill(0)
    },
    step: ({ inputs }) => {
      const angle = inputs[0]
      block.outputValues[0] = Math.sin(angle)
      block.outputValues[1] = Math.cos(angle)
      block.outputValues[2] = wrapAngle(angle)
    },
  }
}

export function createSqrtBlock(ctx: BlockContext): RuntimeBlock {
  const block = blockShell(ctx)

  return {
    ...block,
    continuous: true,
    reset: () => {
      block.outputValues[0] = 0
      block.initialOutputs[0] = 0
    },
    step: ({ inputs }) => {
      block.outputValues[0] = inputs[0] > 0 ? Math.sqrt(inputs[0]) : 0
    },
  }
}

export function createAtan2Block(ctx: BlockContext): RuntimeBlock {
  const block = blockShell(ctx)

  return {
    ...block,
    continuous: true,
    reset: () => {
      block.outputValues[0] = 0
      block.initialOutputs[0] = 0
    },
    step: ({ inputs }) => {
      block.outputValues[0] = Math.atan2(inputs[0], inputs[1])
    },
  }
}

export function createCompareBlock(ctx: BlockContext): RuntimeBlock {
  const block = blockShell(ctx)

  const blockImpl: RuntimeBlock = {
    ...block,
    continuous: true,
    reset: () => {
      blockImpl.outputValues[0] = 0
      blockImpl.initialOutputs[0] = 0
    },
    step: ({ inputs }) => {
      const a = inputs[0]
      const b = inputs[1]
      const mode = paramString(blockImpl.params, 'mode', 'gt')
      let result: boolean
      switch (mode) {
        case 'ge':
          result = a >= b
          break
        case 'lt':
          result = a < b
          break
        case 'le':
          result = a <= b
          break
        case 'eq':
          result = a === b
          break
        case 'ne':
          result = a !== b
          break
        case 'gt':
        default:
          result = a > b
          break
      }
      blockImpl.outputValues[0] = result ? 1 : 0
    },
  }

  return blockImpl
}

export function createSelectBlock(ctx: BlockContext): RuntimeBlock {
  const block = blockShell(ctx)

  return {
    ...block,
    continuous: true,
    reset: () => {
      block.outputValues[0] = 0
      block.initialOutputs[0] = 0
    },
    step: ({ inputs }) => {
      block.outputValues[0] = inputs[0] >= 0.5 ? inputs[1] : inputs[2]
    },
  }
}

export function createAccumulatorBlock(ctx: BlockContext): RuntimeBlock {
  const block = blockShell(ctx)
  let state = paramNumber(ctx.params, 'initial', 0)

  const blockImpl: RuntimeBlock = {
    ...block,
    continuous: true,
    reset: () => {
      state = paramNumber(blockImpl.params, 'initial', 0)
      blockImpl.outputValues[0] = state
      blockImpl.outputValues[1] = state
      blockImpl.initialOutputs[0] = state
      blockImpl.initialOutputs[1] = state
    },
    step: ({ inputs, connected }) => {
      const previous = state
      const reset = connected[1] ? inputs[1] : 0
      state = (reset >= 0.5 ? 0 : state) + inputs[0]
      blockImpl.outputValues[0] = state
      blockImpl.outputValues[1] = previous
    },
  }

  return blockImpl
}

export function createSampleHoldBlock(ctx: BlockContext): RuntimeBlock {
  const block = blockShell(ctx)
  let held = paramNumber(ctx.params, 'initial', 0)

  const blockImpl: RuntimeBlock = {
    ...block,
    continuous: true,
    reset: () => {
      held = paramNumber(blockImpl.params, 'initial', 0)
      blockImpl.outputValues[0] = held
      blockImpl.initialOutputs[0] = held
    },
    step: ({ inputs }) => {
      if (inputs[1] >= 0.5) {
        held = inputs[0]
      }
      blockImpl.outputValues[0] = held
    },
  }

  return blockImpl
}
