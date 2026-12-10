import { paramString } from '../params'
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

/**
 * 触发输出：把布尔信号转换为标准触发。
 * - rising：输入 0→1 时输出单 tick 1；
 * - falling：输入 1→0 时输出单 tick 1；
 * - level：输入为 1 时持续输出 1。
 */
export function createTriggerOutBlock(ctx: BlockContext): RuntimeBlock {
  const block = blockShell(ctx)
  let previous = false

  const blockImpl: RuntimeBlock = {
    ...block,
    continuous: true,
    reset: () => {
      previous = false
      blockImpl.outputValues[0] = 0
      blockImpl.initialOutputs[0] = 0
    },
    step: ({ inputs }) => {
      const current = truth(inputs[0])
      const mode = paramString(blockImpl.params, 'mode', 'rising')
      let output: number
      if (mode === 'falling') {
        output = !current && previous ? 1 : 0
      } else if (mode === 'level') {
        output = current ? 1 : 0
      } else {
        output = current && !previous ? 1 : 0
      }
      blockImpl.outputValues[0] = output
      previous = current
    },
  }

  return blockImpl
}
