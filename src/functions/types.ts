import { z } from 'zod'
import { componentParamSchema, componentPortSchema } from '../schema/project'

export const functionPortSchema = componentPortSchema.extend({
  kind: z.enum(['number', 'bool', 'trigger']).optional(),
})

export const functionBindingsSchema = z.object({
  init: z.string().max(120).optional(),
  update: z.string().min(1).max(120),
  reset: z.string().max(120).optional(),
  trigger: z.string().max(120).optional(),
})

export const functionDefinitionSchema = z.object({
  id: z.string().min(1).max(120),
  name: z.string().min(1).max(120),
  description: z.string().max(1000).default(''),
  libraryId: z.string().min(1).max(100).optional(),
  libraryName: z.string().min(1).max(120).optional(),
  inputs: z.array(functionPortSchema),
  outputs: z.array(functionPortSchema),
  params: z.array(componentParamSchema),
  implementation: z.string(),
  bindings: functionBindingsSchema,
})

export type FunctionPort = z.infer<typeof functionPortSchema>
export type FunctionBindings = z.infer<typeof functionBindingsSchema>
export type FunctionDefinition = z.infer<typeof functionDefinitionSchema>
