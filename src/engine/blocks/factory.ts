import type { BlockContext, RuntimeBlock } from '../runtime'
import {
  createFunctionBlock,
  createGainBlock,
  createScopeBlock,
  createSumBlock,
  createVariableBlock,
} from './basic'

export function createRuntimeBlock(ctx: BlockContext): RuntimeBlock {
  switch (ctx.type) {
    case 'variable':
      return createVariableBlock(ctx)
    case 'function':
      return createFunctionBlock(ctx)
    case 'sum':
      return createSumBlock(ctx)
    case 'gain':
      return createGainBlock(ctx)
    case 'scope':
      return createScopeBlock(ctx)
    default:
      throw new Error(`元件类型「${ctx.type}」尚未实现`)
  }
}
