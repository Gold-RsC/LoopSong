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

function componentParamNumber(params: Record<string, unknown>): number {
  if (typeof params.value === 'boolean') {
    return params.value ? 1 : 0
  }
  return paramNumber(params, 'value', 0)
}

/** 组件参数源：输出实例参数当前值；布尔参数输出 1 / 0。 */
export function createComponentParamBlock(ctx: BlockContext): RuntimeBlock {
  const block = blockShell(ctx)

  const impl: RuntimeBlock = {
    ...block,
    continuous: true,
    reset: () => {
      const value = componentParamNumber(impl.params)
      impl.outputValues[0] = value
      impl.initialOutputs[0] = value
    },
    step: () => {
      impl.outputValues[0] = componentParamNumber(impl.params)
    },
    onParamsChanged: () => {
      // 值在下一 tick 输出，和普通块参数修改语义一致
    },
  }

  return impl
}
