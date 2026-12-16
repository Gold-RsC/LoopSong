import { paramNumber, paramString } from '../params'
import { blockShell, type BlockContext, type RuntimeBlock } from '../runtime'

function truth(value: number): boolean {
  return value >= 0.5
}

export function createAndBlock(ctx: BlockContext): RuntimeBlock {
  const block = blockShell(ctx)

  return {
    ...block,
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
      } else if (mode === 'change') {
        output = current !== previous ? 1 : 0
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

/** 周期触发：按 period / offset 在指定 tick 输出单 tick 触发脉冲。 */
export function createTriggerClockBlock(ctx: BlockContext): RuntimeBlock {
  const block = blockShell(ctx)

  return {
    ...block,
    reset: () => {
      block.outputValues[0] = 0
      block.initialOutputs[0] = 0
    },
    step: ({ tick, inputs, connected }) => {
      const period = Math.max(1, Math.round(paramNumber(block.params, 'period', 1)))
      const offset = Math.max(0, Math.round(paramNumber(block.params, 'offset', 0)))
      const enabled = !connected[0] || truth(inputs[0])
      const due = tick >= offset && (tick - offset) % period === 0
      block.outputValues[0] = enabled && due ? 1 : 0
    },
  }
}

/** 触发转数据：显式把触发语义 0/1 转为数值数据；被 __trigger 门控冻结时保持上一拍数值。 */
export function createTriggerToDataBlock(ctx: BlockContext): RuntimeBlock {
  const block = blockShell(ctx)
  return {
    ...block,
    reset: () => {
      block.outputValues[0] = 0
      block.initialOutputs[0] = 0
    },
    step: ({ inputs }) => {
      block.outputValues[0] = truth(inputs[0]) ? 1 : 0
    },
  }
}

/** 启动触发：复位后首个 tick 输出一次触发脉冲。 */
export function createTriggerStartBlock(ctx: BlockContext): RuntimeBlock {
  const block = blockShell(ctx)
  let started = false

  return {
    ...block,
    reset: () => {
      started = false
      block.outputValues[0] = 0
      block.initialOutputs[0] = 0
    },
    step: () => {
      block.outputValues[0] = started ? 0 : 1
      started = true
    },
  }
}
