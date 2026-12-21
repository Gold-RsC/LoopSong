import { z } from 'zod'
import {
  componentDefinitionSchema,
  type ComponentDefinition,
  type FunctionModuleDefinition,
} from '../schema/project'
import { isLibraryBundleRaw, parseLibraryBundleObject } from '../schema/libraryBundle'
import { collectComponentDependencies } from './definitions'

const STORAGE_KEY = 'loopsong.component-library.v1'
export const COMPONENTS_CHANGED_EVENT = 'loopsong-components-changed'

const componentPackageSchema = z.object({
  format: z.literal('loopsong-component'),
  version: z.literal(1),
  components: z.array(componentDefinitionSchema).min(1),
})

export type ComponentPackage = z.infer<typeof componentPackageSchema>

/** 内置组件的 id 统一使用 builtin. 前缀，不能写入本地组件库。 */
export function isBuiltinComponentId(id: string): boolean {
  return id.startsWith('builtin.')
}

export function loadLocalComponents(): ComponentDefinition[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) {
      return []
    }
    const parsed = z.array(componentDefinitionSchema).safeParse(JSON.parse(raw))
    if (!parsed.success) {
      return []
    }
    const normalized = parsed.data
      .map((component) =>
        component.libraryId
          ? component
          : { ...component, libraryId: 'local', libraryName: '本地组件' },
      )
      .filter((component) => !isBuiltinComponentId(component.id))
    if (JSON.stringify(normalized) !== JSON.stringify(parsed.data)) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(normalized))
    }
    return normalized
  } catch {
    return []
  }
}

export function saveLocalComponents(components: ComponentDefinition[]): void {
  try {
    const sanitized = components.filter((component) => !isBuiltinComponentId(component.id))
    localStorage.setItem(STORAGE_KEY, JSON.stringify(sanitized))
  } catch {
    // localStorage 不可用时仍允许当前工程使用组件
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(COMPONENTS_CHANGED_EVENT))
  }
}

export function upsertLocalComponent(component: ComponentDefinition): ComponentDefinition[] {
  const current = loadLocalComponents()
  if (isBuiltinComponentId(component.id)) {
    return current
  }
  const index = current.findIndex((entry) => entry.id === component.id)
  if (index >= 0) {
    current[index] = structuredClone(component)
  } else {
    current.push(structuredClone(component))
  }
  saveLocalComponents(current)
  return current
}

export function removeLocalComponent(componentId: string): ComponentDefinition[] {
  const next = loadLocalComponents().filter((component) => component.id !== componentId)
  saveLocalComponents(next)
  return next
}

export function removeLocalLibrary(libraryId: string): ComponentDefinition[] {
  const next = loadLocalComponents().filter(
    (component) => (component.libraryId ?? 'local') !== libraryId,
  )
  saveLocalComponents(next)
  return next
}

export function buildComponentPackage(
  component: ComponentDefinition,
  all: ComponentDefinition[],
): ComponentPackage {
  return {
    format: 'loopsong-component',
    version: 1,
    components: collectComponentDependencies(component, all),
  }
}

export function parseComponentPackage(text: string): ComponentDefinition[] {
  const raw: unknown = JSON.parse(text)
  const parsed = componentPackageSchema.safeParse(raw)
  if (!parsed.success) {
    throw new Error(
      parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('；'),
    )
  }
  return parsed.data.components
}

const componentLibraryPackageSchema = z.object({
  format: z.literal('loopsong-component-library'),
  version: z.literal(1),
  id: z.string().min(1).optional(),
  name: z.string().min(1).max(120),
  components: z.array(componentDefinitionSchema).min(1),
})

export interface ComponentLibraryPackage {
  format: 'loopsong-component-library'
  version: 1
  id?: string
  name: string
  components: ComponentDefinition[]
}

export function assignComponentsToLibrary(
  components: ComponentDefinition[],
  libraryId: string,
  libraryName: string,
): ComponentDefinition[] {
  return components.map((component) => ({
    ...structuredClone(component),
    libraryId,
    libraryName,
  }))
}

export function buildComponentLibraryPackage(
  libraryId: string,
  libraryName: string,
  components: ComponentDefinition[],
  all: ComponentDefinition[],
): ComponentLibraryPackage {
  const seen = new Set<string>()
  const output: ComponentDefinition[] = []
  for (const component of components) {
    for (const dependency of collectComponentDependencies(component, all)) {
      if (!seen.has(dependency.id)) {
        seen.add(dependency.id)
        output.push({
          ...structuredClone(dependency),
          libraryId,
          libraryName,
        })
      }
    }
  }
  return {
    format: 'loopsong-component-library',
    version: 1,
    id: libraryId,
    name: libraryName,
    components: output,
  }
}

export function parseComponentLibraryPackage(text: string): {
  id?: string
  name: string
  components: ComponentDefinition[]
  functions?: FunctionModuleDefinition[]
} {
  const raw: unknown = JSON.parse(text)
  if (isLibraryBundleRaw(raw)) {
    const bundle = parseLibraryBundleObject(raw)
    return {
      id: bundle.id,
      name: bundle.name,
      components: bundle.components,
      functions: bundle.functions,
    }
  }
  const library = componentLibraryPackageSchema.safeParse(raw)
  if (library.success) {
    return {
      id: library.data.id,
      name: library.data.name,
      components: library.data.components,
    }
  }
  const single = componentPackageSchema.safeParse(raw)
  if (single.success) {
    const fallbackName = single.data.components[0]?.name ?? '导入组件库'
    return {
      name: fallbackName,
      components: single.data.components,
    }
  }
  throw new Error(
    library.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('；'),
  )
}
