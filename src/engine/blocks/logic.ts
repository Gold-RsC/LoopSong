import { blockShell, type BlockContext, type RuntimeBlock } from '../runtime'

function truth(value: number): boolean {
  return value >= 0.5
}

export function createAndBlock(ctx: BlockContext): RuntimeBlock {
  const block = blockShell(ctx)

  return {
    ...block,
    continuous: true,
    reset: () => {
      block.outputValues[0] = 0
      block.initialOutputs[0] = 0
    },
    step: ({ inputs }) => {
      block.outputValues[0] = truth(inputs[0]) && truth(inputs[1]) ? 1 : 0
    },
  }
}

export function createOrBlock(ctx: BlockContext): RuntimeBlock {
  const block = blockShell(ctx)

  return {
    ...block,
    continuous: true,
    reset: () => {
      block.outputValues[0] = 0
      block.initialOutputs[0] = 0
    },
    step: ({ inputs }) => {
      block.outputValues[0] = truth(inputs[0]) || truth(inputs[1]) ? 1 : 0
    },
  }
}

export function createNotBlock(ctx: BlockContext): RuntimeBlock {
  const block = blockShell(ctx)

  return {
    ...block,
    continuous: true,
    reset: () => {
      block.outputValues[0] = 0
      block.initialOutputs[0] = 0
    },
    step: ({ inputs }) => {
      block.outputValues[0] = truth(inputs[0]) ? 0 : 1
    },
  }
}

export function createXorBlock(ctx: BlockContext): RuntimeBlock {
  const block = blockShell(ctx)

  return {
    ...block,
    continuous: true,
    reset: () => {
      block.outputValues[0] = 0
      block.initialOutputs[0] = 0
    },
    step: ({ inputs }) => {
      block.outputValues[0] = truth(inputs[0]) !== truth(inputs[1]) ? 1 : 0
    },
  }
}
