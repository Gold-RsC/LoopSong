import { z } from 'zod'
import { toSnakeCaseId, uniqueSemanticId } from '../lib/id'
import {
  functionModuleSchema,
  type FunctionMethodDefinition,
  type FunctionModuleDefinition,
  type ComponentDefinition,
  type ComponentParam,
} from '../schema/project'
import { isLibraryBundleRaw, parseLibraryBundleObject } from '../schema/libraryBundle'

const STORAGE_KEY = 'loopsong.function-modules.v1'
export const FUNCTION_MODULES_CHANGED_EVENT = 'loopsong-function-modules-changed'

const moduleLibraryPackageSchema = z.object({
  format: z.literal('loopsong-function-module-library'),
  version: z.literal(1),
  id: z.string().min(1).optional(),
  name: z.string().min(1).max(120),
  modules: z.array(functionModuleSchema).min(1),
})

const singleModulePackageSchema = z.object({
  format: z.literal('loopsong-function-module'),
  version: z.literal(1),
  module: functionModuleSchema,
})

export interface FunctionModuleLibraryPackage {
  format: 'loopsong-function-module-library'
  version: 1
  id?: string
  name: string
  modules: FunctionModuleDefinition[]
}

export const DEFAULT_FUNCTION_MODULE_SOURCE = `function init() {
  // 特殊固定钩子：实例创建或仿真复位时自动调用，可读取 this.tickRate / this.dt
  this.output = 0
}

function update(u) {
  // 普通 template 方法：通过 this 读写实例状态，返回值映射到节点输出；无返回则无输出
  this.output = u
  return { y: this.output }
}

function get() {
  // 特殊固定钩子 getter：只读返回内部状态快照，不改变实例状态
  return { output: this.output }
}

module.exports = { init, update, get }`

export function isBuiltinFunctionModuleId(id: string): boolean {
  return id.startsWith('builtin.')
}

export function createEmptyFunctionModule(): FunctionModuleDefinition {
  return {
    id: uniqueSemanticId(
      'function',
      loadLocalFunctionModules().map((entry) => entry.id),
      'function',
    ),
    name: '新函数对象',
    description: '',
    libraryId: 'local',
    libraryName: '本地函数',
    source: DEFAULT_FUNCTION_MODULE_SOURCE,
    params: [],
    methods: [
      {
        name: 'update',
        label: '更新',
        inputs: [{ id: 'u', label: 'u' }],
        outputs: [{ id: 'y', label: 'y', kind: 'number' }],
      },
    ],
    getter: {
      name: 'get',
      label: '读取状态',
      fields: [{ id: 'output', label: '输出', kind: 'number' }],
    },
  }
}

function extractParamNames(params: string): string[] {
  const trimmed = params.trim()
  if (!trimmed) {
    return []
  }
  return trimmed
    .split(',')
    .map(
      (part) =>
        part
          .trim()
          .split(/[=:]/)[0]
          ?.trim()
          .replace(/^\.\.\./, '') ?? '',
    )
    .filter((name) => /^[A-Za-z_$][\w$]*$/.test(name))
}

/** 从普通 JS 源码中粗略检测导出/顶层函数签名，作为导入后的初始方法描述。 */
export function createFunctionModuleFromSource(
  name: string,
  source: string,
): FunctionModuleDefinition {
  const methodParams = new Map<string, string[]>()
  const patterns = [
    /function\s+([A-Za-z_$][\w$]*)\s*\(([^)]*)\)/g,
    /(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:function\s*)?\(([^)]*)\)\s*(?:=>|\{)/g,
  ]
  for (const pattern of patterns) {
    for (const match of source.matchAll(pattern)) {
      const fnName = match[1]
      if (fnName && !methodParams.has(fnName)) {
        methodParams.set(fnName, extractParamNames(match[2] ?? ''))
      }
    }
  }
  const hasExports = /module\.exports|exports\.[A-Za-z_$]/.test(source)
  const fnNames = [...methodParams.keys()]
  const hasGetter = methodParams.has('get')
  let finalSource = source
  if (!hasGetter) {
    finalSource = `${finalSource.trimEnd()}\n\nfunction get() {\n  return {}\n}\n`
    if (/module\.exports\s*=\s*\{/.test(finalSource)) {
      finalSource = finalSource.replace(/module\.exports\s*=\s*\{/, 'module.exports = { get,')
    } else if (/exports\.[A-Za-z_$]/.test(finalSource)) {
      finalSource = `${finalSource.trimEnd()}\nmodule.exports.get = get\n`
    } else {
      finalSource = `${finalSource.trimEnd()}\nmodule.exports = { ${[...fnNames, 'get'].join(', ')} }\n`
    }
  } else if (!hasExports && fnNames.length > 0) {
    finalSource = `${source.trimEnd()}\n\nmodule.exports = { ${fnNames.join(', ')} }\n`
  }
  const params: ComponentParam[] = (methodParams.get('init') ?? []).map((paramName) => ({
    id: paramName,
    label: paramName,
    kind: 'number' as const,
    defaultValue: 0,
  }))
  const methods: FunctionMethodDefinition[] = fnNames
    .filter((fnName) => fnName !== 'init' && fnName !== 'get')
    .map((fnName) => ({
      name: fnName,
      label: fnName,
      inputs: (methodParams.get(fnName) ?? []).map((paramName) => ({
        id: paramName,
        label: paramName,
      })),
      outputs: [{ id: 'y', label: 'y', kind: 'number' as const }],
    }))
  if (methods.length === 0) {
    methods.push({
      name: 'update',
      label: '更新',
      inputs: [{ id: 'u', label: 'u' }],
      outputs: [{ id: 'y', label: 'y', kind: 'number' }],
    })
  }
  return {
    id: uniqueSemanticId(
      toSnakeCaseId(name) || 'function',
      loadLocalFunctionModules().map((entry) => entry.id),
      'function',
    ),
    name,
    description: `从 ${name}.js 导入`,
    libraryId: 'local',
    libraryName: '本地函数',
    source: finalSource,
    params,
    methods,
    getter: {
      name: 'get',
      label: '读取状态',
      fields: [],
    },
  }
}

export function loadLocalFunctionModules(): FunctionModuleDefinition[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) {
      return []
    }
    const parsed = z.array(functionModuleSchema).safeParse(JSON.parse(raw))
    if (!parsed.success) {
      return []
    }
    const normalized = parsed.data.filter((entry) => !isBuiltinFunctionModuleId(entry.id))
    if (normalized.length !== parsed.data.length) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(normalized))
    }
    return normalized
  } catch {
    return []
  }
}

export function saveLocalFunctionModules(modules: FunctionModuleDefinition[]): void {
  try {
    const sanitized = modules.filter((entry) => !isBuiltinFunctionModuleId(entry.id))
    localStorage.setItem(STORAGE_KEY, JSON.stringify(sanitized))
  } catch {
    // localStorage 不可用时仍允许当前工程使用
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(FUNCTION_MODULES_CHANGED_EVENT))
  }
}

export function upsertLocalFunctionModule(
  module: FunctionModuleDefinition,
): FunctionModuleDefinition[] {
  const current = loadLocalFunctionModules()
  if (isBuiltinFunctionModuleId(module.id)) {
    return current
  }
  const index = current.findIndex((entry) => entry.id === module.id)
  if (index >= 0) {
    current[index] = structuredClone(module)
  } else {
    current.push(structuredClone(module))
  }
  saveLocalFunctionModules(current)
  return current
}

export function removeLocalFunctionModule(moduleId: string): FunctionModuleDefinition[] {
  const next = loadLocalFunctionModules().filter((entry) => entry.id !== moduleId)
  saveLocalFunctionModules(next)
  return next
}

export function removeLocalFunctionModuleLibrary(libraryId: string): FunctionModuleDefinition[] {
  const next = loadLocalFunctionModules().filter(
    (entry) => (entry.libraryId ?? 'local') !== libraryId,
  )
  saveLocalFunctionModules(next)
  return next
}

export function buildFunctionModulePackage(
  libraryId: string,
  libraryName: string,
  modules: FunctionModuleDefinition[],
): FunctionModuleLibraryPackage {
  return {
    format: 'loopsong-function-module-library',
    version: 1,
    id: libraryId,
    name: libraryName,
    modules: modules.map((entry) => ({
      ...structuredClone(entry),
      libraryId,
      libraryName,
    })),
  }
}

export function parseFunctionModulePackage(text: string): {
  id?: string
  name: string
  modules: FunctionModuleDefinition[]
  components?: ComponentDefinition[]
} {
  const raw: unknown = JSON.parse(text)
  if (isLibraryBundleRaw(raw)) {
    const bundle = parseLibraryBundleObject(raw)
    return {
      id: bundle.id,
      name: bundle.name,
      modules: bundle.functions,
      components: bundle.components,
    }
  }
  const library = moduleLibraryPackageSchema.safeParse(raw)
  if (library.success) {
    return {
      id: library.data.id,
      name: library.data.name,
      modules: library.data.modules,
    }
  }
  const single = singleModulePackageSchema.safeParse(raw)
  if (single.success) {
    return {
      name: single.data.module.libraryName ?? single.data.module.name,
      modules: [single.data.module],
    }
  }
  throw new Error(
    library.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('；'),
  )
}
