import { z } from 'zod'
import { functionDefinitionSchema, type FunctionDefinition } from './types'

const STORAGE_KEY = 'loopsong.function-library.v1'
export const FUNCTIONS_CHANGED_EVENT = 'loopsong-functions-changed'

const functionPackageSchema = z.object({
  format: z.literal('loopsong-function'),
  version: z.literal(1),
  function: functionDefinitionSchema,
})

const functionLibraryPackageSchema = z.object({
  format: z.literal('loopsong-function-library'),
  version: z.literal(1),
  id: z.string().min(1).optional(),
  name: z.string().min(1).max(120),
  functions: z.array(functionDefinitionSchema).min(1),
})

export interface FunctionLibraryPackage {
  format: 'loopsong-function-library'
  version: 1
  id?: string
  name: string
  functions: FunctionDefinition[]
}

/** 内置算法示例的 id 统一使用 builtin. 前缀，不能写入本地函数库。 */
function isBuiltinFunctionId(id: string): boolean {
  return id.startsWith('builtin.')
}

export function loadLocalFunctions(): FunctionDefinition[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) {
      return []
    }
    const parsed = z.array(functionDefinitionSchema).safeParse(JSON.parse(raw))
    if (!parsed.success) {
      return []
    }
    const normalized = parsed.data.filter((entry) => !isBuiltinFunctionId(entry.id))
    if (normalized.length !== parsed.data.length) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(normalized))
    }
    return normalized
  } catch {
    return []
  }
}

export function saveLocalFunctions(functions: FunctionDefinition[]): void {
  try {
    const sanitized = functions.filter((entry) => !isBuiltinFunctionId(entry.id))
    localStorage.setItem(STORAGE_KEY, JSON.stringify(sanitized))
  } catch {
    // localStorage 不可用时仍允许当前工程使用函数
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(FUNCTIONS_CHANGED_EVENT))
  }
}

export function upsertLocalFunction(functionDefinition: FunctionDefinition): FunctionDefinition[] {
  const current = loadLocalFunctions()
  if (isBuiltinFunctionId(functionDefinition.id)) {
    return current
  }
  const index = current.findIndex((entry) => entry.id === functionDefinition.id)
  if (index >= 0) {
    current[index] = structuredClone(functionDefinition)
  } else {
    current.push(structuredClone(functionDefinition))
  }
  saveLocalFunctions(current)
  return current
}

export function removeLocalFunction(functionId: string): FunctionDefinition[] {
  const next = loadLocalFunctions().filter((entry) => entry.id !== functionId)
  saveLocalFunctions(next)
  return next
}

export function removeLocalFunctionLibrary(libraryId: string): FunctionDefinition[] {
  const next = loadLocalFunctions().filter((entry) => (entry.libraryId ?? 'local') !== libraryId)
  saveLocalFunctions(next)
  return next
}

export function assignFunctionsToLibrary(
  functions: FunctionDefinition[],
  libraryId: string,
  libraryName: string,
): FunctionDefinition[] {
  return functions.map((entry) => ({
    ...structuredClone(entry),
    libraryId,
    libraryName,
  }))
}

export function buildFunctionLibraryPackage(
  libraryId: string,
  libraryName: string,
  functions: FunctionDefinition[],
): FunctionLibraryPackage {
  return {
    format: 'loopsong-function-library',
    version: 1,
    id: libraryId,
    name: libraryName,
    functions: functions.map((entry) => ({
      ...structuredClone(entry),
      libraryId,
      libraryName,
    })),
  }
}

export function parseFunctionLibraryPackage(text: string): {
  id?: string
  name: string
  functions: FunctionDefinition[]
} {
  const raw: unknown = JSON.parse(text)
  const library = functionLibraryPackageSchema.safeParse(raw)
  if (library.success) {
    return {
      id: library.data.id,
      name: library.data.name,
      functions: library.data.functions,
    }
  }
  const single = functionPackageSchema.safeParse(raw)
  if (single.success) {
    return {
      name: single.data.function.libraryName ?? single.data.function.name,
      functions: [single.data.function],
    }
  }
  throw new Error(
    library.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('；'),
  )
}
