import { createGaussian } from '../noise'
import { paramBoolean, paramNumber, paramNumberList, paramString } from '../params'
import { blockShell, type BlockContext, type RuntimeBlock, type StepArgs } from '../runtime'
import { ScopeBuffer, type ScopeTriggerEdge, type ScopeTriggerMode } from '../scopeBuffer'

const TWO_PI = Math.PI * 2

function wrap01(value: number): number {
  return ((value % 1) + 1) % 1
}

export function createVariableBlock(ctx: BlockContext): RuntimeBlock {
  const block = blockShell(ctx)
  let value = paramNumber(ctx.params, 'initial', 0)
  let seed = paramNumber(ctx.params, 'noiseSeed', 1)
  let setInitialized = false
  let gaussian = createGaussian(`variable:${seed}`)

  const blockImpl: RuntimeBlock = {
    ...block,
    reset: () => {
      value = paramNumber(blockImpl.params, 'initial', 0)
      seed = paramNumber(blockImpl.params, 'noiseSeed', 1)
      setInitialized = false
      gaussian = createGaussian(`variable:${seed}`)
      blockImpl.outputValues[0] = value
      blockImpl.initialOutputs[0] = value
    },
    step: ({ inputs, connected }: StepArgs) => {
      const writable = paramBoolean(blockImpl.params, 'writable', true)
      const initial = paramNumber(blockImpl.params, 'initial', 0)
      const variance = Math.max(0, paramNumber(blockImpl.params, 'noiseVariance', 0))
      const followInput = writable && connected[0] && setInitialized
      const base = followInput ? inputs[0] : initial
      const noise = variance > 0 ? Math.sqrt(variance) * gaussian.next() : 0
      setInitialized = true
      value = base + noise
      blockImpl.outputValues[0] = value
    },
    onParamsChanged: () => {
      const nextSeed = paramNumber(blockImpl.params, 'noiseSeed', 1)
      if (nextSeed !== seed) {
        seed = nextSeed
        gaussian = createGaussian(`variable:${seed}`)
      }
    },
  }

  return blockImpl
}

export function createConstantBlock(ctx: BlockContext): RuntimeBlock {
  const block = blockShell(ctx)

  const blockImpl: RuntimeBlock = {
    ...block,
    continuous: true,
    reset: () => {
      const value = paramNumber(blockImpl.params, 'value', 0)
      blockImpl.outputValues[0] = value
      blockImpl.initialOutputs[0] = value
    },
    step: () => {
      blockImpl.outputValues[0] = paramNumber(blockImpl.params, 'value', 0)
    },
  }

  return blockImpl
}

export function createClockBlock(ctx: BlockContext): RuntimeBlock {
  const block = blockShell(ctx)

  return {
    ...block,
    continuous: true,
    reset: () => {
      block.outputValues[0] = 0
      block.outputValues[1] = 0
      block.initialOutputs[0] = 0
      block.initialOutputs[1] = 0
    },
    step: ({ time, dt }: StepArgs) => {
      block.outputValues[0] = time
      block.outputValues[1] = dt
    },
  }
}

export function createFunctionBlock(ctx: BlockContext): RuntimeBlock {
  const block = blockShell(ctx)
  let seed = paramNumber(ctx.params, 'noiseSeed', 1)
  let inputsInitialized = false
  let liveParams: Record<string, number> | null = null
  let gaussian = createGaussian(`function:${seed}`)

  const blockImpl: RuntimeBlock = {
    ...block,
    reset: () => {
      seed = paramNumber(blockImpl.params, 'noiseSeed', 1)
      inputsInitialized = false
      liveParams = null
      gaussian = createGaussian(`function:${seed}`)
      blockImpl.outputValues[0] = 0
      blockImpl.initialOutputs[0] = 0
    },
    step: ({ time, inputs, connected }: StepArgs) => {
      // 参数端口已连接时：首次触发使用设定值作为初值，之后跟随输入更新
      const followInputs = inputsInitialized
      const amplitude =
        connected[0] && followInputs ? inputs[0] : paramNumber(blockImpl.params, 'amplitude', 1)
      const frequency =
        connected[1] && followInputs ? inputs[1] : paramNumber(blockImpl.params, 'frequency', 50)
      const phase =
        connected[2] && followInputs ? inputs[2] : paramNumber(blockImpl.params, 'phase', 0)
      const offset =
        connected[3] && followInputs ? inputs[3] : paramNumber(blockImpl.params, 'offset', 0)
      inputsInitialized = true
      liveParams = { amplitude, frequency, phase, offset }
      const waveform = paramString(blockImpl.params, 'waveform', 'sine')
      const duty = Math.min(1, Math.max(0, paramNumber(blockImpl.params, 'duty', 0.5)))
      const startTime = paramNumber(blockImpl.params, 'startTime', 0)
      const softStart = Math.max(0, paramNumber(blockImpl.params, 'softStart', 0))
      const envelope = softStart > 0 ? Math.min(1, Math.max(0, time / softStart)) : 1
      const cycle = frequency * time + phase / TWO_PI

      const shape = ((): number => {
        switch (waveform) {
          case 'sine':
            return Math.sin(TWO_PI * cycle)
          case 'cosine':
            return Math.cos(TWO_PI * cycle)
          case 'square':
            return Math.sin(TWO_PI * cycle) >= 0 ? 1 : -1
          case 'triangle':
            return (2 / Math.PI) * Math.asin(Math.sin(TWO_PI * cycle))
          case 'sawtooth':
            return 2 * wrap01(cycle) - 1
          case 'pulse':
            return wrap01(cycle) < duty ? 1 : 0
          case 'step':
            return time >= startTime ? 1 : 0
          case 'ramp':
            return time >= startTime ? time - startTime : 0
          case 'dc':
            return 1
          case 'noise':
            return gaussian.next()
          default:
            return 0
        }
      })()

      blockImpl.outputValues[0] = offset + amplitude * shape * envelope
    },
    onParamsChanged: () => {
      const nextSeed = paramNumber(blockImpl.params, 'noiseSeed', 1)
      if (nextSeed !== seed) {
        seed = nextSeed
        gaussian = createGaussian(`function:${seed}`)
      }
    },
    getLiveParams: () => liveParams,
  }

  return blockImpl
}

export function createSumBlock(ctx: BlockContext): RuntimeBlock {
  const block = blockShell(ctx)
  const fallback = ctx.inputs.map(() => 1)

  const blockImpl: RuntimeBlock = {
    ...block,
    reset: () => {
      blockImpl.outputValues[0] = 0
      blockImpl.initialOutputs[0] = 0
    },
    step: ({ inputs, connected }: StepArgs) => {
      const signs = paramNumberList(blockImpl.params, 'signs', fallback)
      let sum = 0
      for (let index = 0; index < inputs.length; index += 1) {
        if (connected[index]) {
          sum += (signs[index] ?? 1) * inputs[index]
        }
      }
      blockImpl.outputValues[0] = sum
    },
  }

  return blockImpl
}

export function createGainBlock(ctx: BlockContext): RuntimeBlock {
  const block = blockShell(ctx)

  const blockImpl: RuntimeBlock = {
    ...block,
    reset: () => {
      blockImpl.outputValues[0] = 0
      blockImpl.initialOutputs[0] = 0
    },
    step: ({ inputs, connected }: StepArgs) => {
      const gain = paramNumber(blockImpl.params, 'k', 1)
      blockImpl.outputValues[0] = connected[0] ? gain * inputs[0] : 0
    },
  }

  return blockImpl
}

export function createScopeBlock(ctx: BlockContext): RuntimeBlock {
  const block = blockShell(ctx)
  const portIds = ctx.inputs.map((port) => port.id)
  const tickRate = ctx.tickRate
  let buffer = new ScopeBuffer(
    paramNumber(ctx.params, 'bufferSize', 100000),
    portIds,
    ctx.connected,
  )

  const blockImpl: RuntimeBlock = {
    ...block,
    reset: () => {
      buffer.reset()
    },
    step: ({ time, inputs }: StepArgs) => {
      buffer.sample(time, inputs)
    },
    getScopeFrame: () => {
      const timeWindow = paramNumber(blockImpl.params, 'timeWindow', 0.02)
      const modeRaw = paramString(blockImpl.params, 'triggerMode', 'auto')
      const mode: ScopeTriggerMode = modeRaw === 'free' || modeRaw === 'normal' ? modeRaw : 'auto'
      const edgeRaw = paramString(blockImpl.params, 'triggerEdge', 'rising')
      const edge: ScopeTriggerEdge = edgeRaw === 'falling' ? 'falling' : 'rising'
      return buffer.getFrame(blockImpl.id, timeWindow, tickRate, 1200, {
        mode,
        edge,
        level: paramNumber(blockImpl.params, 'triggerLevel', 0),
        portId: paramString(blockImpl.params, 'triggerSource', ''),
      })
    },
    getScopeCsv: () => buffer.toCsv(),
    onParamsChanged: () => {
      const nextSize = Math.max(
        100,
        Math.floor(paramNumber(blockImpl.params, 'bufferSize', 100000)),
      )
      if (nextSize !== buffer.size) {
        buffer = new ScopeBuffer(nextSize, portIds, ctx.connected)
      }
    },
  }

  return blockImpl
}
