import { PidController } from '../controllers/pid'
import { ResonantController } from '../controllers/resonant'
import { paramBoolean, paramNumber } from '../params'
import { blockShell, type BlockContext, type RuntimeBlock, type StepArgs } from '../runtime'

interface ControllerCore {
  reset: () => void
  syncParams: () => void
  step: (error: number, measurement: number, feedforward: number, dt: number) => number
}

function createCore(ctx: BlockContext): ControllerCore {
  if (ctx.type === 'pr' || ctx.type === 'qpr') {
    const resonant = new ResonantController(ctx.params, ctx.type, ctx.tickRate, ctx.trigger.period)
    return {
      reset: () => resonant.reset(),
      syncParams: () => resonant.syncParams(),
      step: (error, _measurement, feedforward) => resonant.step(error, feedforward),
    }
  }
  const pid = new PidController(ctx.params, ctx.type !== 'pOnly')
  return {
    reset: () => pid.reset(),
    syncParams: () => pid.syncParams(),
    step: pid.step.bind(pid),
  }
}

export function createControllerBlock(ctx: BlockContext): RuntimeBlock {
  const block = blockShell(ctx)
  const core = createCore(ctx)

  const initialOutput = (): number => paramNumber(blockImpl.params, 'initialOutput', 0)

  const blockImpl: RuntimeBlock = {
    ...block,
    reset: () => {
      core.reset()
      const initial = initialOutput()
      blockImpl.outputValues[0] = initial
      blockImpl.initialOutputs[0] = initial
    },
    step: ({ inputs, connected, dt }: StepArgs) => {
      const reference = connected[0] ? inputs[0] : 0
      const measurement = connected[1] ? inputs[1] : 0
      const feedforwardEnabled = paramBoolean(blockImpl.params, 'ffEnabled', false)
      const feedforward = connected[2] && feedforwardEnabled ? inputs[2] : 0
      const error = reference - measurement
      blockImpl.outputValues[0] = core.step(error, measurement, feedforward, dt)
    },
    onParamsChanged: () => {
      core.syncParams()
      blockImpl.initialOutputs[0] = initialOutput()
    },
  }

  return blockImpl
}
