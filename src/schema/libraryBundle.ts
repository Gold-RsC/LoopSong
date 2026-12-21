import { z } from 'zod'
import {
  componentDefinitionSchema,
  functionModuleSchema,
  type ComponentDefinition,
  type FunctionModuleDefinition,
} from './project'

export const LIBRARY_BUNDLE_FORMAT = 'loopsong-library-bundle'

export const libraryBundleSchema = z
  .object({
    format: z.literal(LIBRARY_BUNDLE_FORMAT),
    version: z.literal(1),
    id: z.string().min(1).max(120).optional(),
    name: z.string().min(1).max(120),
    components: z.array(componentDefinitionSchema).default([]),
    functions: z.array(functionModuleSchema).default([]),
  })
  .superRefine((bundle, ctx) => {
    if (bundle.components.length === 0 && bundle.functions.length === 0) {
      ctx.addIssue({
        code: 'custom',
        message: '导出包至少需要包含一个组件或函数对象',
      })
    }
  })

export type LibraryBundle = z.infer<typeof libraryBundleSchema>

export function isLibraryBundleRaw(raw: unknown): boolean {
  return (
    typeof raw === 'object' &&
    raw !== null &&
    (raw as { format?: unknown }).format === LIBRARY_BUNDLE_FORMAT
  )
}

export function parseLibraryBundleObject(raw: unknown): LibraryBundle {
  const parsed = libraryBundleSchema.safeParse(raw)
  if (!parsed.success) {
    throw new Error(
      parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('；'),
    )
  }
  return parsed.data
}

export function buildLibraryBundle(options: {
  name: string
  components?: ComponentDefinition[]
  functions?: FunctionModuleDefinition[]
  id?: string
}): LibraryBundle {
  return {
    format: LIBRARY_BUNDLE_FORMAT,
    version: 1,
    ...(options.id ? { id: options.id } : {}),
    name: options.name,
    components: (options.components ?? []).map((component) => structuredClone(component)),
    functions: (options.functions ?? []).map((module) => structuredClone(module)),
  }
}
