import { paramNumber } from '../params'
import { blockShell, type BlockContext, type RuntimeBlock, type StepArgs } from '../runtime'

/** 组件输入/输出接口：同 tick 原样传递，不引入额外延迟。 */
export function createComponentAliasBlock(ctx: BlockContext): RuntimeBlock {
  const block = blockShell(ctx)

  return {
    ...block,
    continuous: true,
    reset: () => {
      block.outputValues[0] = 0
      block.initialOutputs[0] = 0
    },
    step: ({ inputs }: StepArgs) => {
      block.outputValues[0] = inputs[0]
    },
  }
}

/** 组件参数源：输出实例参数当前值。 */
export function createComponentParamBlock(ctx: BlockContext): RuntimeBlock {
  const block = blockShell(ctx)

  const impl: RuntimeBlock = {
    ...block,
    continuous: true,
    reset: () => {
      const value = paramNumber(impl.params, 'value', 0)
      impl.outputValues[0] = value
      impl.initialOutputs[0] = value
    },
    step: () => {
      impl.outputValues[0] = paramNumber(impl.params, 'value', 0)
    },
    onParamsChanged: () => {
      // 值在下一 tick 输出，和普通块参数修改语义一致
    },
  }

  return impl
}
