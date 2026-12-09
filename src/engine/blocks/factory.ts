import type { BlockContext, RuntimeBlock } from '../runtime'
import {
  createFunctionBlock,
  createGainBlock,
  createScopeBlock,
  createSumBlock,
  createVariableBlock,
} from './basic'
import { createComponentAliasBlock, createComponentParamBlock } from './components'
import { createControllerBlock } from './controllers'
import {
  createDivideBlock,
  createIntegratorBlock,
  createMultiplyBlock,
  createSaturationBlock,
  createUnitDelayBlock,
} from './plants'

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
    case 'componentInput':
    case 'componentOutput':
      return createComponentAliasBlock(ctx)
    case 'componentParam':
      return createComponentParamBlock(ctx)
    case 'pOnly':
    case 'pi':
    case 'pd':
    case 'pid':
    case 'pr':
    case 'qpr':
      return createControllerBlock(ctx)
    case 'integrator':
      return createIntegratorBlock(ctx)
    case 'multiply':
      return createMultiplyBlock(ctx)
    case 'divide':
      return createDivideBlock(ctx)
    case 'saturation':
      return createSaturationBlock(ctx)
    case 'unitDelay':
      return createUnitDelayBlock(ctx)
    default:
      throw new Error(`元件类型「${ctx.type}」尚未实现`)
  }
}
