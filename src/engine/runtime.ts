import type { PortDef } from '../blocks/catalog'
import type { FunctionModuleHost } from './functionRuntime'
import type { ProbeReading, ScopeFrame } from './types'

export interface StepArgs {
  tick: number
  time: number
  dt: number
  tickRate: number
  inputs: Float64Array
  connected: boolean[]
  /** 面向对象函数模块运行时宿主，仅函数调用块使用。 */
  functionHost?: FunctionModuleHost
}

export interface RuntimeBlock {
  id: string
  type: string
  name: string
  params: Record<string, unknown>
  inputValues: Float64Array
  inputSources: Int32Array
  /** 输入端口 id，用于运行时错误定位。 */
  inputPortIds: string[]
  /** 反馈环回边：读取上一 tick 的输出，其余输入读取当前 tick 刚写入的值。 */
  inputDelayed: boolean[]
  inputConnected: boolean[]
  /** 端口未真正接线时使用的直接设定常数及启用标记。 */
  inputFallbacks: Float64Array
  inputFallbackActive: boolean[]
  /** 兼容旧工程：某些输入在 params 中保存默认直接值（如函数幅值 / 饱和上下限）。 */
  inputFallbackDefaults: Float64Array
  inputFallbackHasDefault: boolean[]
  /** 该输入端口是否允许直接设定常数（仅触发端口不允许）。 */
  inputFallbackAllowed: boolean[]
  outputValues: Float64Array
  /** 输出端口 id，用于运行时错误定位。 */
  outputPortIds: string[]
  /** 输出端口显示名（与 outputPortIds 顺序一致），用于调试单步等界面展示。 */
  outputPortLabels: string[]
  outputOffsets: Int32Array
  initialOutputs: Float64Array
  /** 拓扑执行序号；同一 tick 内按此顺序执行。 */
  topoIndex: number
  /**
   * 触发作用域门控：每个元素是上游触发信号在全局信号数组中的下标。
   * 为空表示根作用域（每个系统 tick 执行）；全部 ≥ 0.5 时本节点才实际执行。
   */
  scopeGates: number[]
  /** 触发语义输出在 outputValues 中的下标：冻结时这些输出清零（数据输出保留）。 */
  triggerOutputIndices: number[]
  /** 系统完成输出 `__done` 的 outputValues 下标；-1 表示没有 __done。 */
  doneOutputIndex: number
  /** 常量表达式：启动时求值一次，之后不再进入调度队列。 */
  constexpr: boolean
  reset: () => void
  step: (args: StepArgs) => void
  /** tick 末采样：用于 z⁻¹ 等需要读取本 tick 最终输入的块。 */
  endTick?: (args: StepArgs) => void
  onParamsChanged?: (params: Record<string, unknown>) => void
  getScopeFrame?: () => ScopeFrame | null
  getScopeCsv?: () => string | null
  getLiveParams?: () => Record<string, number> | null
  getProbeReading?: () => ProbeReading | null
  resetProbeReading?: () => void
}

export interface BlockContext {
  id: string
  type: string
  name: string
  params: Record<string, unknown>
  tickRate: number
  inputs: PortDef[]
  outputs: PortDef[]
  connected: boolean[]
  /** 面向对象函数模块运行时宿主，仅函数调用块使用。 */
  functionHost?: FunctionModuleHost
}

export function blockShell(ctx: BlockContext): Omit<RuntimeBlock, 'reset' | 'step'> {
  return {
    id: ctx.id,
    type: ctx.type,
    name: ctx.name,
    params: ctx.params,
    inputValues: new Float64Array(ctx.inputs.length),
    inputSources: new Int32Array(ctx.inputs.length).fill(-1),
    inputPortIds: ctx.inputs.map((port) => port.id),
    inputDelayed: ctx.inputs.map(() => false),
    inputConnected: ctx.connected,
    inputFallbacks: new Float64Array(ctx.inputs.length),
    inputFallbackActive: ctx.inputs.map(() => false),
    inputFallbackDefaults: new Float64Array(ctx.inputs.length),
    inputFallbackHasDefault: ctx.inputs.map(() => false),
    inputFallbackAllowed: ctx.inputs.map(() => true),
    outputValues: new Float64Array(ctx.outputs.length),
    outputPortIds: ctx.outputs.map((port) => port.id),
    outputPortLabels: ctx.outputs.map((port) => port.label),
    outputOffsets: new Int32Array(ctx.outputs.length).fill(-1),
    initialOutputs: new Float64Array(ctx.outputs.length),
    topoIndex: 0,
    scopeGates: [],
    triggerOutputIndices: [],
    doneOutputIndex: -1,
    constexpr: false,
  }
}
