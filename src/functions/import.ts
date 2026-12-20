import { toSnakeCaseId, uniqueSemanticId } from '../lib/id'
import type { FunctionBindings, FunctionDefinition } from './types'

const JS_SOURCE_EXTENSIONS = /\.(?:js|mjs|cjs)$/i

const JS_KEYWORDS = new Set(['if', 'for', 'while', 'switch', 'catch', 'function', 'with', 'return'])

export function isJsFunctionSource(fileName: string): boolean {
  return JS_SOURCE_EXTENSIONS.test(fileName)
}

export function detectJsFunctionNames(code: string): string[] {
  const names = new Set<string>()
  const patterns = [
    /function\s+([A-Za-z_$][\w$]*)\s*\(/g,
    /(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?(?:function|\()/g,
    /(?:module\.)?exports\.([A-Za-z_$][\w$]*)\s*=/g,
    /(?:^|[,{\s])([A-Za-z_$][\w$]*)\s*\([^)]*\)\s*\{/g,
  ]
  for (const pattern of patterns) {
    for (const match of code.matchAll(pattern)) {
      const name = match[1]
      if (name && !JS_KEYWORDS.has(name)) {
        names.add(name)
      }
    }
  }
  return [...names]
}

function findName(names: string[], pattern: RegExp): string | undefined {
  return names.find((name) => pattern.test(name))
}

export function suggestBindings(names: string[]): FunctionBindings {
  const init = findName(names, /^(?:init|.*_init)$/i)
  const update =
    findName(names, /^(?:update|step|run|.*_(?:update|step|run))$/i) ??
    names.find((name) => name !== init) ??
    'update'
  const reset = findName(names, /^(?:reset|.*_reset)$/i)
  const trigger =
    findName(names, /^(?:trigger|is_?trigger|.*_(?:trigger|is_?trigger))$/i) ??
    findName(names, /^(?:data_?ready|.*_data_?ready)$/i)
  return {
    init,
    update,
    reset,
    trigger,
  }
}

function safeFunctionName(name: string, fallback: string): string {
  return /^[A-Za-z_$][\w$]*$/.test(name) ? name : fallback
}

export function buildImplementationSkeleton(bindings: FunctionBindings): string {
  const initName = bindings.init ? safeFunctionName(bindings.init, 'init') : undefined
  const updateName = safeFunctionName(bindings.update, 'update')
  const resetName = bindings.reset ? safeFunctionName(bindings.reset, 'reset') : undefined
  const triggerName = bindings.trigger ? safeFunctionName(bindings.trigger, 'trigger') : undefined
  const lines = ['// ctx: { state, params, inputs, outputs, tick, time, dt, tickRate }', '']
  if (initName) {
    lines.push(`function ${initName}(ctx) {`, '  ctx.state = {}', '}', '')
  }
  if (resetName) {
    lines.push(`function ${resetName}(ctx) {`, '  ctx.state = {}', '}', '')
  }
  lines.push(
    `function ${updateName}(ctx) {`,
    '  // 返回 { 输出端口id: 数值 }',
    '  return { y: ctx.inputs.u ?? 0 }',
    '}',
    '',
  )
  if (triggerName) {
    lines.push(
      `function ${triggerName}(ctx) {`,
      '  // 在 Update 后调用；返回布尔写入 trigger 输出',
      '  return true',
      '}',
      '',
    )
  }
  const exported = [initName, resetName, triggerName, updateName].filter((name): name is string =>
    Boolean(name),
  )
  lines.push(`module.exports = { ${exported.join(', ')} }`)
  return lines.join('\n')
}

function appendExportsIfMissing(code: string, names: string[]): string {
  if (
    names.length === 0 ||
    /module\.exports|exports\.[A-Za-z_$]|export\s+(?:default|function|const|let|var|\{)/.test(code)
  ) {
    return code
  }
  const lines = names.map(
    (name) => `module.exports.${name} = typeof ${name} === 'undefined' ? undefined : ${name}`,
  )
  return `${code.trimEnd()}\n\n${lines.join('\n')}\n`
}

export interface JsSourceFileInput {
  name: string
  content: string
}

export function createFunctionFromJsSources(sources: JsSourceFileInput[]): FunctionDefinition {
  const jsSource = sources.map((file) => `// ── ${file.name} ──\n${file.content}`).join('\n\n')
  const names = detectJsFunctionNames(jsSource)
  const bindings = suggestBindings(names)
  const implementation = appendExportsIfMissing(jsSource, names)
  const baseFile = sources[0]
  const name =
    baseFile?.name.replace(/\.[^.]+$/, '') || `导入函数 ${new Date().toLocaleString('zh-CN')}`
  return {
    id: uniqueSemanticId(toSnakeCaseId(name) || 'function', [], 'function'),
    name,
    description: sources.length > 0 ? `从 ${sources.map((file) => file.name).join('、')} 导入` : '',
    libraryId: 'local',
    libraryName: '本地函数',
    inputs: [{ id: 'u', label: 'u' }],
    outputs: [{ id: 'y', label: 'y', kind: 'number' }],
    params: [],
    implementation,
    bindings,
  }
}

export function createEmptyFunctionDefinition(): FunctionDefinition {
  return {
    id: uniqueSemanticId('function', [], 'function'),
    name: '新函数',
    description: '',
    libraryId: 'local',
    libraryName: '本地函数',
    inputs: [{ id: 'u', label: 'u' }],
    outputs: [{ id: 'y', label: 'y', kind: 'number' }],
    params: [],
    implementation: buildImplementationSkeleton({ update: 'update' }),
    bindings: { update: 'update' },
  }
}
