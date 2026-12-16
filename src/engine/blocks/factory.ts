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
import {
  createComponentAliasBlock,
  createComponentDoneBlock,
  createComponentParamBlock,
} from './components'
import { createControllerBlock } from './controllers'
import { createFunctionCallBlock } from './functionCall'
import { createUserFunctionBlock } from './functions'
import {
  createAndBlock,
  createNotBlock,
  createOrBlock,
  createTriggerClockBlock,
  createTriggerOutBlock,
  createTriggerStartBlock,
  createTriggerToDataBlock,
  createXorBlock,
} from './logic'
import {
  createAbsBlock,
  createAccumulatorBlock,
  createAtan2Block,
  createCompareBlock,
  createExpBlock,
  createLnBlock,
  createMaxBlock,
  createMinBlock,
  createModBlock,
  createPowBlock,
  createRoundBlock,
  createSampleHoldBlock,
  createSelectBlock,
  createSignBlock,
  createSinCosBlock,
  createSqrtBlock,
} from './math'
import { createProbeBlock } from './probe'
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
    case 'probe':
      return createProbeBlock(ctx)
    case 'componentInput':
    case 'componentOutput':
      return createComponentAliasBlock(ctx)
    case 'componentParam':
      return createComponentParamBlock(ctx)
    case 'componentDone':
      return createComponentDoneBlock(ctx)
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
    case 'abs':
      return createAbsBlock(ctx)
    case 'min':
      return createMinBlock(ctx)
    case 'max':
      return createMaxBlock(ctx)
    case 'pow':
      return createPowBlock(ctx)
    case 'exp':
      return createExpBlock(ctx)
    case 'ln':
      return createLnBlock(ctx)
    case 'round':
      return createRoundBlock(ctx)
    case 'mod':
      return createModBlock(ctx)
    case 'sign':
      return createSignBlock(ctx)
    case 'and':
      return createAndBlock(ctx)
    case 'or':
      return createOrBlock(ctx)
    case 'not':
      return createNotBlock(ctx)
    case 'xor':
      return createXorBlock(ctx)
    case 'triggerOut':
      return createTriggerOutBlock(ctx)
    case 'triggerClock':
      return createTriggerClockBlock(ctx)
    case 'triggerStart':
      return createTriggerStartBlock(ctx)
    case 'triggerToData':
      return createTriggerToDataBlock(ctx)
    case 'accumulator':
      return createAccumulatorBlock(ctx)
    case 'sampleHold':
      return createSampleHoldBlock(ctx)
    case 'userFunction':
      return createUserFunctionBlock(ctx)
    case 'functionCall':
      return createFunctionCallBlock(ctx)
    default:
      throw new Error(`元件类型「${ctx.type}」尚未实现`)
  }
}
