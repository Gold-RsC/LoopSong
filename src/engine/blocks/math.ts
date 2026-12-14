import { paramNumber, paramString } from '../params'
import { blockShell, type BlockContext, type RuntimeBlock } from '../runtime'

const TWO_PI = Math.PI * 2

/** 与模板 mbase.h 的 MATH_PI（3.1415926f）保持一致。 */
const TEMPLATE_PI = 3.1415926
const TEMPLATE_TWO_PI = TEMPLATE_PI * 2

const SIN_LUT_SIZE = 512
const SIN_LUT_SCALE = SIN_LUT_SIZE / TEMPLATE_TWO_PI
const SIN_LUT = Float32Array.from({ length: SIN_LUT_SIZE }, (_, index) =>
  Math.sin((2 * Math.PI * index) / SIN_LUT_SIZE),
)

function wrapAngle(angle: number, period = TWO_PI): number {
  return ((angle % period) + period) % period
}

/** 与模板 dsp/sin_lut 的 Sin_Lut_Get 一致：512 点表 + 线性插值。 */
function sinLutWrapped(theta: number): number {
  const pos = theta * SIN_LUT_SCALE
  const index = Math.floor(pos)
  const frac = pos - index
  const y0 = SIN_LUT[index & (SIN_LUT_SIZE - 1)]
  const y1 = SIN_LUT[(index + 1) & (SIN_LUT_SIZE - 1)]
  return y0 + (y1 - y0) * frac
}

function sinLut(theta: number): number {
  return sinLutWrapped(wrapAngle(theta, TEMPLATE_TWO_PI))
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
      const method = paramString(block.params, 'method', 'exact')
      if (method === 'lut') {
        const wrapped = wrapAngle(angle, TEMPLATE_TWO_PI)
        block.outputValues[0] = sinLutWrapped(wrapped)
        block.outputValues[1] = sinLut(angle + TEMPLATE_PI / 2)
        block.outputValues[2] = wrapped
        return
      }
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

export function createClampBlock(ctx: BlockContext): RuntimeBlock {
  const block = blockShell(ctx)

  return {
    ...block,
    continuous: true,
    reset: () => {
      block.outputValues[0] = 0
      block.initialOutputs[0] = 0
    },
    step: ({ inputs, connected }) => {
      const value = connected[0] ? inputs[0] : 0
      const minimum = connected[1] ? inputs[1] : Number.NEGATIVE_INFINITY
      const maximum = connected[2] ? inputs[2] : Number.POSITIVE_INFINITY
      block.outputValues[0] = Math.min(Math.max(value, minimum), maximum)
    },
  }
}

export function createAbsBlock(ctx: BlockContext): RuntimeBlock {
  const block = blockShell(ctx)

  return {
    ...block,
    continuous: true,
    reset: () => {
      block.outputValues[0] = 0
      block.initialOutputs[0] = 0
    },
    step: ({ inputs }) => {
      block.outputValues[0] = Math.abs(inputs[0])
    },
  }
}

export function createMinBlock(ctx: BlockContext): RuntimeBlock {
  const block = blockShell(ctx)

  return {
    ...block,
    continuous: true,
    reset: () => {
      block.outputValues[0] = 0
      block.initialOutputs[0] = 0
    },
    step: ({ inputs }) => {
      block.outputValues[0] = Math.min(inputs[0], inputs[1])
    },
  }
}

export function createMaxBlock(ctx: BlockContext): RuntimeBlock {
  const block = blockShell(ctx)

  return {
    ...block,
    continuous: true,
    reset: () => {
      block.outputValues[0] = 0
      block.initialOutputs[0] = 0
    },
    step: ({ inputs }) => {
      block.outputValues[0] = Math.max(inputs[0], inputs[1])
    },
  }
}

export function createPowBlock(ctx: BlockContext): RuntimeBlock {
  const block = blockShell(ctx)

  return {
    ...block,
    continuous: true,
    reset: () => {
      block.outputValues[0] = 0
      block.initialOutputs[0] = 0
    },
    step: ({ inputs }) => {
      const result = Math.pow(inputs[0], inputs[1])
      block.outputValues[0] = Number.isFinite(result) ? result : 0
    },
  }
}

export function createExpBlock(ctx: BlockContext): RuntimeBlock {
  const block = blockShell(ctx)

  return {
    ...block,
    continuous: true,
    reset: () => {
      block.outputValues[0] = 0
      block.initialOutputs[0] = 0
    },
    step: ({ inputs }) => {
      block.outputValues[0] = Math.exp(Math.min(709, inputs[0]))
    },
  }
}

export function createLnBlock(ctx: BlockContext): RuntimeBlock {
  const block = blockShell(ctx)

  return {
    ...block,
    continuous: true,
    reset: () => {
      block.outputValues[0] = 0
      block.initialOutputs[0] = 0
    },
    step: ({ inputs }) => {
      block.outputValues[0] = inputs[0] > 0 ? Math.log(inputs[0]) : 0
    },
  }
}

export function createRoundBlock(ctx: BlockContext): RuntimeBlock {
  const block = blockShell(ctx)

  return {
    ...block,
    continuous: true,
    reset: () => {
      block.outputValues[0] = 0
      block.initialOutputs[0] = 0
    },
    step: ({ inputs }) => {
      const mode = paramString(block.params, 'mode', 'floor')
      switch (mode) {
        case 'ceil':
          block.outputValues[0] = Math.ceil(inputs[0])
          break
        case 'round':
          block.outputValues[0] = Math.round(inputs[0])
          break
        case 'trunc':
          block.outputValues[0] = Math.trunc(inputs[0])
          break
        case 'floor':
        default:
          block.outputValues[0] = Math.floor(inputs[0])
          break
      }
    },
  }
}

export function createModBlock(ctx: BlockContext): RuntimeBlock {
  const block = blockShell(ctx)

  return {
    ...block,
    continuous: true,
    reset: () => {
      block.outputValues[0] = 0
      block.initialOutputs[0] = 0
    },
    step: ({ inputs }) => {
      if (inputs[1] === 0) {
        block.outputValues[0] = 0
        return
      }
      const result = inputs[0] - inputs[1] * Math.floor(inputs[0] / inputs[1])
      block.outputValues[0] = Number.isFinite(result) ? result : 0
    },
  }
}

export function createSignBlock(ctx: BlockContext): RuntimeBlock {
  const block = blockShell(ctx)

  return {
    ...block,
    continuous: true,
    reset: () => {
      block.outputValues[0] = 0
      block.initialOutputs[0] = 0
    },
    step: ({ inputs }) => {
      block.outputValues[0] = Math.sign(inputs[0])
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
