import type {
  FunctionInstanceConfig,
  FunctionMethodDefinition,
  FunctionModuleDefinition,
} from '../schema/project'
import { findBuiltinFunctionModule } from '../functions/builtinModules'

interface InstanceEntry {
  module: FunctionModuleDefinition
  instance: Record<string, unknown>
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * 面向对象函数模块的运行时宿主。
 *
 * - 每个「模块实例」只对源码求值一次，实例之间通过 this / 闭包隔离状态；
 * - 实例创建后自动调用 init(...); init 参数来自 module.params 与 functionInstances 配置；
 * - 其他导出函数都是普通方法，由函数调用节点在触发有效时调用；
 * - 仿真复位时清空实例表，下一次创建会重新求值并再次自动调用 init。
 */
export class FunctionModuleHost {
  private readonly entries = new Map<string, InstanceEntry>()
  private readonly projectModules: FunctionModuleDefinition[]
  private readonly instanceConfigs: FunctionInstanceConfig[]
  private readonly tickRate: number

  constructor(
    projectModules: FunctionModuleDefinition[],
    instanceConfigs: FunctionInstanceConfig[],
    tickRate: number,
  ) {
    this.projectModules = projectModules
    this.instanceConfigs = instanceConfigs.map((entry) => ({
      ...entry,
      initArgs: structuredClone(entry.initArgs ?? {}),
    }))
    this.tickRate = tickRate
  }

  /**
   * 更新某个函数对象实例的 init 参数：不重置仿真 tick，仅丢弃该实例缓存，
   * 下次方法调用时按新参数重新创建并执行 init。
   */
  updateInstanceInitArgs(
    moduleId: string,
    instanceId: string,
    initArgs: Record<string, unknown> | null,
  ): void {
    const index = this.instanceConfigs.findIndex(
      (entry) => entry.moduleId === moduleId && entry.id === instanceId,
    )
    if (initArgs === null) {
      if (index >= 0) {
        this.instanceConfigs.splice(index, 1)
      }
    } else if (index >= 0) {
      this.instanceConfigs[index] = {
        id: instanceId,
        moduleId,
        initArgs: structuredClone(initArgs),
      }
    } else {
      this.instanceConfigs.push({
        id: instanceId,
        moduleId,
        initArgs: structuredClone(initArgs),
      })
    }
    const suffix = `\u0000${moduleId}\u0000${instanceId}`
    for (const key of [...this.entries.keys()]) {
      if (key.endsWith(suffix)) {
        this.entries.delete(key)
      }
    }
  }

  private resolveModule(moduleId: string): FunctionModuleDefinition {
    const module =
      this.projectModules.find((entry) => entry.id === moduleId) ??
      findBuiltinFunctionModule(moduleId)
    if (!module) {
      throw new Error(`找不到函数对象模块 ${moduleId}`)
    }
    return module
  }

  private initArguments(module: FunctionModuleDefinition, instanceId: string): unknown[] {
    const config = this.instanceConfigs.find(
      (entry) => entry.moduleId === module.id && entry.id === instanceId,
    )
    return module.params.map((param) => {
      if (config && Object.prototype.hasOwnProperty.call(config.initArgs, param.id)) {
        return structuredClone(config.initArgs[param.id])
      }
      return structuredClone(param.defaultValue)
    })
  }

  clear(): void {
    this.entries.clear()
  }

  ensureInstance(key: string, moduleId: string, instanceId: string): InstanceEntry {
    const existing = this.entries.get(key)
    if (existing) {
      return existing
    }
    const module = this.resolveModule(moduleId)
    const args = this.initArguments(module, instanceId)
    const moduleObject: { exports: Record<string, unknown> } = { exports: {} }
    let returned: unknown
    try {
      const factory = new Function('module', 'exports', module.source)
      returned = factory(moduleObject, moduleObject.exports)
    } catch (error) {
      throw new Error(`函数对象「${module.name}」源码解析失败：${describeError(error)}`, {
        cause: error,
      })
    }
    const exported =
      returned && typeof returned === 'object' && !Array.isArray(returned)
        ? (returned as Record<string, unknown>)
        : moduleObject.exports
    let instance: Record<string, unknown>
    try {
      if (typeof exported === 'function') {
        const prototype = (exported as { prototype?: Record<string, unknown> }).prototype
        if (prototype && typeof prototype.init === 'function') {
          instance = new (exported as new () => Record<string, unknown>)()
        } else {
          instance = new (exported as new (...values: unknown[]) => Record<string, unknown>)(
            ...args,
          )
        }
      } else if (exported && typeof exported === 'object') {
        instance = Object.create(exported) as Record<string, unknown>
      } else {
        throw new Error('源码必须导出方法对象（module.exports = { ... }）')
      }
      instance.tickRate = this.tickRate
      instance.dt = 1 / this.tickRate
      if (typeof instance.init === 'function') {
        ;(instance.init as (...values: unknown[]) => unknown).apply(instance, args)
      }
    } catch (error) {
      throw new Error(`函数对象「${module.name}」初始化失败：${describeError(error)}`, {
        cause: error,
      })
    }
    const entry = { module, instance }
    this.entries.set(key, entry)
    return entry
  }

  callMethod(
    key: string,
    moduleId: string,
    instanceId: string,
    methodName: string,
    args: number[],
  ): unknown {
    const entry = this.ensureInstance(key, moduleId, instanceId)
    const method = entry.instance[methodName]
    if (typeof method !== 'function') {
      throw new Error(`函数对象「${entry.module.name}」没有可调用的方法「${methodName}」`)
    }
    try {
      return (method as (...values: unknown[]) => unknown).apply(entry.instance, args)
    } catch (error) {
      throw new Error(
        `函数对象「${entry.module.name}」方法「${methodName}」执行失败：${describeError(error)}`,
        { cause: error },
      )
    }
  }

  methodsOf(module: FunctionModuleDefinition): FunctionMethodDefinition[] {
    return module.methods
  }

  isGetterMethod(moduleId: string, methodName: string): boolean {
    const module = this.resolveModule(moduleId)
    const getter = module.getter
    if (!getter) {
      return false
    }
    return (getter.name || 'get') === methodName
  }
}
