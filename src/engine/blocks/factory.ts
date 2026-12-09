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
  createDcMotorBlock,
  createFirstOrderBlock,
  createIntegratorBlock,
  createLcBlock,
  createSaturationBlock,
  createSecondOrderBlock,
  createStateSpaceBlock,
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
    case 'firstOrder':
      return createFirstOrderBlock(ctx)
    case 'lc':
      return createLcBlock(ctx)
    case 'stateSpace':
      return createStateSpaceBlock(ctx)
    case 'secondOrder':
      return createSecondOrderBlock(ctx)
    case 'dcMotor':
      return createDcMotorBlock(ctx)
    case 'saturation':
      return createSaturationBlock(ctx)
    case 'unitDelay':
      return createUnitDelayBlock(ctx)
    default:
      throw new Error(`元件类型「${ctx.type}」尚未实现`)
  }
}
