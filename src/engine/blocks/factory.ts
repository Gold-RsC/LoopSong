import type { BlockContext, RuntimeBlock } from '../runtime'
import {
  createClockBlock,
  createConstantBlock,
  createFunctionBlock,
  createGainBlock,
  createScopeBlock,
  createSumBlock,
  createVariableBlock,
} from './basic'
import { createComponentAliasBlock, createComponentParamBlock } from './components'
import { createControllerBlock } from './controllers'
import {
  createAccumulatorBlock,
  createAtan2Block,
  createCompareBlock,
  createSampleHoldBlock,
  createSelectBlock,
  createSinCosBlock,
  createSqrtBlock,
} from './math'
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
    case 'constant':
      return createConstantBlock(ctx)
    case 'clock':
      return createClockBlock(ctx)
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
    case 'sinCos':
      return createSinCosBlock(ctx)
    case 'sqrt':
      return createSqrtBlock(ctx)
    case 'atan2':
      return createAtan2Block(ctx)
    case 'compare':
      return createCompareBlock(ctx)
    case 'select':
      return createSelectBlock(ctx)
    case 'accumulator':
      return createAccumulatorBlock(ctx)
    case 'sampleHold':
      return createSampleHoldBlock(ctx)
    default:
      throw new Error(`元件类型「${ctx.type}」尚未实现`)
  }
}
