import type { PortDef, TriggerDef } from '../blocks/catalog'
import type { ScopeFrame } from './types'

export interface StepArgs {
  tick: number
  time: number
  dt: number
  tickRate: number
  inputs: Float64Array
  connected: boolean[]
}

export interface RuntimeBlock {
  id: string
  type: string
  name: string
  params: Record<string, unknown>
  trigger: TriggerDef
  continuous: boolean
  nextTick: number
  inputValues: Float64Array
  inputSources: Int32Array
  inputConnected: boolean[]
  outputValues: Float64Array
  outputOffsets: Int32Array
  initialOutputs: Float64Array
  reset: () => void
  step: (args: StepArgs) => void
  onParamsChanged?: (params: Record<string, unknown>) => void
  getScopeFrame?: () => ScopeFrame | null
  getScopeCsv?: () => string | null
  getLiveParams?: () => Record<string, number> | null
}

export interface BlockContext {
  id: string
  type: string
  name: string
  params: Record<string, unknown>
  trigger: TriggerDef
  tickRate: number
  inputs: PortDef[]
  outputs: PortDef[]
  connected: boolean[]
}

export function blockShell(ctx: BlockContext): Omit<RuntimeBlock, 'reset' | 'step'> {
  return {
    id: ctx.id,
    type: ctx.type,
    name: ctx.name,
    params: ctx.params,
    trigger: { ...ctx.trigger },
    continuous: false,
    nextTick: ctx.trigger.offset,
    inputValues: new Float64Array(ctx.inputs.length),
    inputSources: new Int32Array(ctx.inputs.length).fill(-1),
    inputConnected: [...ctx.connected],
    outputValues: new Float64Array(ctx.outputs.length),
    outputOffsets: new Int32Array(ctx.outputs.length).fill(-1),
    initialOutputs: new Float64Array(ctx.outputs.length),
  }
}
