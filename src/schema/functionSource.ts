import {
  parse,
  type ArrowFunctionExpression,
  type FunctionDeclaration,
  type FunctionExpression,
  type ObjectExpression,
  type Program,
  type Property,
} from 'acorn'
import type { FunctionModuleDefinition, FunctionGetterDefinition } from './project'

export interface FunctionSourceIssue {
  severity: 'error' | 'warning'
  message: string
}

type FunctionNode = FunctionDeclaration | FunctionExpression | ArrowFunctionExpression

interface ExportedFunction {
  arity: number | null
  node?: FunctionNode
  refName?: string
}

function functionArity(node: FunctionNode): number | null {
  if (node.params.some((param) => param.type === 'RestElement')) {
    return null
  }
  return node.params.length
}

function propertyKeyName(property: Property): string | null {
  const key = property.key
  if (key.type === 'Identifier') {
    return key.name
  }
  if (key.type === 'Literal') {
    return String(key.value)
  }
  return null
}

function expressionKeyName(node: { type: string; name?: string; value?: unknown }): string | null {
  if (node.type === 'Identifier' && typeof node.name === 'string') {
    return node.name
  }
  if (node.type === 'Literal') {
    return String(node.value)
  }
  return null
}

function collectFunctionDeclarations(program: Program): Map<string, ExportedFunction> {
  const functions = new Map<string, ExportedFunction>()
  for (const statement of program.body) {
    if (statement.type === 'FunctionDeclaration' && statement.id) {
      functions.set(statement.id.name, {
        arity: functionArity(statement),
        node: statement,
      })
      continue
    }
    if (statement.type === 'VariableDeclaration') {
      for (const declaration of statement.declarations) {
        if (
          declaration.id.type === 'Identifier' &&
          declaration.init &&
          (declaration.init.type === 'ArrowFunctionExpression' ||
            declaration.init.type === 'FunctionExpression')
        ) {
          functions.set(declaration.id.name, {
            arity: functionArity(declaration.init),
            node: declaration.init,
          })
        }
      }
    }
  }
  return functions
}

function collectExports(
  program: Program,
  functions: Map<string, ExportedFunction>,
): { known: boolean; factory: boolean; entries: Map<string, ExportedFunction> } {
  const entries = new Map<string, ExportedFunction>()
  let exportsKnown = false
  let factory = false
  const recordValue = (name: string, value: unknown): void => {
    const node = value as { type?: string; params?: unknown[]; name?: string }
    if (node.type === 'FunctionExpression' || node.type === 'ArrowFunctionExpression') {
      const fn = node as FunctionNode
      entries.set(name, { arity: functionArity(fn), node: fn })
    } else if (node.type === 'Identifier' && typeof node.name === 'string') {
      entries.set(name, { arity: null, refName: node.name })
    } else {
      entries.set(name, { arity: null })
    }
  }
  const recordObject = (objectExpression: ObjectExpression): void => {
    exportsKnown = true
    for (const property of objectExpression.properties) {
      if (property.type !== 'Property') {
        continue
      }
      const name = propertyKeyName(property)
      if (name === null) {
        continue
      }
      recordValue(name, property.value)
    }
  }
  for (const statement of program.body) {
    if (statement.type === 'ReturnStatement') {
      if (statement.argument?.type === 'ObjectExpression') {
        recordObject(statement.argument)
      } else if (statement.argument) {
        factory = true
      }
      continue
    }
    if (statement.type !== 'ExpressionStatement') {
      continue
    }
    const expression = statement.expression
    if (expression.type !== 'AssignmentExpression' || expression.operator !== '=') {
      continue
    }
    const left = expression.left
    const right = expression.right
    if (left.type !== 'MemberExpression' || left.computed) {
      continue
    }
    const propertyName = expressionKeyName(
      left.property as { type: string; name?: string; value?: unknown },
    )
    const object = left.object
    const isModuleExportsObject =
      object.type === 'Identifier' && object.name === 'module' && propertyName === 'exports'
    if (isModuleExportsObject) {
      if (right.type === 'ObjectExpression') {
        recordObject(right)
      } else {
        factory = true
      }
      continue
    }
    const isMemberOfModuleExports =
      object.type === 'MemberExpression' &&
      !object.computed &&
      object.object.type === 'Identifier' &&
      object.object.name === 'module' &&
      expressionKeyName(object.property as { type: string; name?: string; value?: unknown }) ===
        'exports'
    if (isMemberOfModuleExports && propertyName !== null) {
      exportsKnown = true
      recordValue(propertyName, right)
      continue
    }
    if (object.type === 'Identifier' && object.name === 'exports' && propertyName !== null) {
      exportsKnown = true
      recordValue(propertyName, right)
    }
  }
  if (!exportsKnown) {
    return { known: false, factory, entries }
  }
  for (const [name, entry] of entries) {
    if (entry.refName) {
      const declared = functions.get(entry.refName)
      if (declared) {
        entries.set(name, { arity: declared.arity, node: declared.node })
      }
    }
  }
  return { known: true, factory, entries }
}

function objectKeys(objectExpression: ObjectExpression): string[] | null {
  const keys: string[] = []
  for (const property of objectExpression.properties) {
    if (property.type !== 'Property') {
      return null
    }
    const name = propertyKeyName(property)
    if (name === null) {
      return null
    }
    keys.push(name)
  }
  return keys
}

function sameKeySet(left: string[], right: string[]): boolean {
  if (left.length !== right.length) {
    return false
  }
  const rightSet = new Set(right)
  return left.every((key) => rightSet.has(key))
}

function objectReturnKeys(node: FunctionNode | undefined): string[] | null {
  if (!node) {
    return null
  }
  if (node.type === 'ArrowFunctionExpression') {
    if (node.body.type === 'ObjectExpression') {
      return objectKeys(node.body)
    }
    if (node.body.type !== 'BlockStatement') {
      return null
    }
  }
  if (node.body.type !== 'BlockStatement') {
    return null
  }
  let commonKeys: string[] | null = null
  let returnCount = 0
  for (const statement of node.body.body) {
    if (statement.type !== 'ReturnStatement') {
      continue
    }
    if (!statement.argument) {
      continue
    }
    returnCount += 1
    if (statement.argument.type !== 'ObjectExpression') {
      return null
    }
    const keys = objectKeys(statement.argument)
    if (keys === null) {
      return null
    }
    if (commonKeys === null) {
      commonKeys = keys
    } else if (!sameKeySet(commonKeys, keys)) {
      return null
    }
  }
  return returnCount > 0 ? commonKeys : null
}

/**
 * 使用 acorn 对自定义函数对象模块源码做静态校验（不执行源码）：
 * 语法、module.exports 导出、方法 / init 参数数量、getter 字段与返回对象是否一致。
 */
export function validateFunctionSource(module: FunctionModuleDefinition): FunctionSourceIssue[] {
  const issues: FunctionSourceIssue[] = []
  const label = `函数对象模块「${module.name}」`
  if (module.source.trim() === '') {
    return issues
  }
  let program: Program
  try {
    program = parse(module.source, {
      ecmaVersion: 'latest',
      sourceType: 'script',
      allowReturnOutsideFunction: true,
      locations: true,
    })
  } catch (error) {
    const location =
      typeof error === 'object' && error !== null && 'loc' in error
        ? (error as { loc?: { line?: number; column?: number } }).loc
        : undefined
    const detail = error instanceof Error ? error.message : String(error)
    const where =
      location?.line !== undefined
        ? `（第 ${location.line} 行第 ${(location.column ?? 0) + 1} 列）`
        : ''
    issues.push({
      severity: 'error',
      message: `${label}源码语法错误${where}：${detail}`,
    })
    return issues
  }

  const declarations = collectFunctionDeclarations(program)
  const exportsInfo = collectExports(program, declarations)
  if (exportsInfo.factory) {
    issues.push({
      severity: 'warning',
      message: `${label}源码使用工厂函数导出形式，跳过导出方法与参数数量的静态检查`,
    })
    return issues
  }
  if (!exportsInfo.known) {
    issues.push({
      severity: 'error',
      message: `${label}源码未找到 module.exports 导出对象（应使用 module.exports = { ... }）`,
    })
    return issues
  }

  if (!exportsInfo.entries.has('init')) {
    issues.push({
      severity: 'error',
      message: `${label}未导出 init（生命周期钩子必须导出）`,
    })
  } else {
    const initEntry = exportsInfo.entries.get('init')
    if (
      initEntry?.arity !== null &&
      initEntry?.arity !== undefined &&
      initEntry.arity !== module.params.length
    ) {
      issues.push({
        severity: 'error',
        message: `${label} init 参数数量（${initEntry.arity}）与 params 声明数量（${module.params.length}）不一致`,
      })
    }
  }

  for (const method of module.methods) {
    const entry = exportsInfo.entries.get(method.name)
    if (!entry) {
      issues.push({
        severity: 'error',
        message: `${label}方法「${method.name}」未在源码导出对象中提供`,
      })
      continue
    }
    if (entry.arity !== null && entry.arity !== method.inputs.length) {
      issues.push({
        severity: 'error',
        message: `${label}方法「${method.name}」源码参数数量（${entry.arity}）与 inputs 声明数量（${method.inputs.length}）不一致`,
      })
    }
    const keys = objectReturnKeys(entry.node)
    if (keys) {
      const declaredIds = method.outputs.map((output) => output.id)
      for (const key of keys) {
        if (!declaredIds.includes(key)) {
          issues.push({
            severity: 'warning',
            message: `${label}方法「${method.name}」源码返回对象包含未声明的输出字段「${key}」`,
          })
        }
      }
      for (const output of method.outputs) {
        if (!keys.includes(output.id)) {
          issues.push({
            severity: 'warning',
            message: `${label}方法「${method.name}」输出字段「${output.id}」未在源码返回对象中出现`,
          })
        }
      }
    }
  }

  const getter: FunctionGetterDefinition | undefined = module.getter
  if (getter) {
    const getterName = getter.name || 'get'
    const entry = exportsInfo.entries.get(getterName)
    if (!entry) {
      issues.push({
        severity: 'error',
        message: `${label}getter 方法「${getterName}」未在源码导出对象中提供`,
      })
    } else {
      if (entry.arity !== null && entry.arity > 0) {
        issues.push({
          severity: 'warning',
          message: `${label}getter 方法「${getterName}」在源码中声明了 ${entry.arity} 个参数，getter 调用时不传参数`,
        })
      }
      const keys = objectReturnKeys(entry.node)
      if (keys) {
        for (const field of getter.fields) {
          if (!keys.includes(field.id)) {
            issues.push({
              severity: 'warning',
              message: `${label}getter 字段「${field.id}」未在源码返回对象中出现`,
            })
          }
        }
      }
    }
  }
  return issues
}
