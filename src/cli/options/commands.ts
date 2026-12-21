/** 参数层：命令行模块与子命令定义及前缀解析。 */
import { CliUsageError } from './usage'

export type CliModuleName = 'sim' | 'eval' | 'check' | 'query'

export interface CliModuleDefinition {
  summary: string
  actions: readonly string[]
}

export const CLI_MODULES: Record<CliModuleName, CliModuleDefinition> = {
  sim: { summary: '仿真运行', actions: ['run', 'summary', 'trace'] },
  eval: { summary: '评估与调参', actions: ['evaluate', 'sweep'] },
  check: { summary: '校验与布局', actions: ['validate', 'pins', 'order', 'layout', 'autolayout'] },
  query: { summary: '结构化查询', actions: ['signals', 'functions', 'function', 'block'] },
}

export interface ResolvedCommand {
  module: CliModuleName
  action: string
  topic: string
  rest: string[]
  argument?: string
}

export function isCliModule(token: string | undefined): token is CliModuleName {
  return token !== undefined && Object.prototype.hasOwnProperty.call(CLI_MODULES, token)
}

export function resolveCommand(argv: string[]): ResolvedCommand | null {
  const [moduleToken, action] = argv
  if (!isCliModule(moduleToken)) {
    return null
  }
  const definition = CLI_MODULES[moduleToken]
  if (action === undefined || action.startsWith('-')) {
    throw new CliUsageError(`缺少子命令：${moduleToken}（可用：${definition.actions.join(' / ')}）`)
  }
  if (!definition.actions.includes(action)) {
    throw new CliUsageError(
      `未知子命令：${moduleToken} ${action}（可用：${definition.actions.join(' / ')}）`,
    )
  }
  let rest = argv.slice(2)
  let argument: string | undefined
  if (moduleToken === 'query' && (action === 'block' || action === 'function')) {
    if (rest.length === 0 || rest[0].startsWith('-')) {
      const hint =
        action === 'block'
          ? 'query block 需要元件类型，例如：query block gain'
          : 'query function 需要函数对象模块 id，例如：query function builtin.module.pi'
      throw new CliUsageError(hint)
    }
    argument = rest[0]
    rest = rest.slice(1)
  }
  return { module: moduleToken, action, topic: `${moduleToken} ${action}`, rest, argument }
}
