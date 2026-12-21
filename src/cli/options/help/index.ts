/** 参数层：按模块 / 子命令选择帮助文本。 */
import { CliUsageError } from '../usage'
import {
  CHECK_AUTOLAYOUT_HELP,
  CHECK_HELP,
  CHECK_LAYOUT_HELP,
  CHECK_ORDER_HELP,
  CHECK_PINS_HELP,
  CHECK_VALIDATE_HELP,
} from './check'
import { EVAL_EVALUATE_HELP, EVAL_HELP, EVAL_SWEEP_HELP } from './eval'
import { OVERVIEW_HELP } from './overview'
import {
  QUERY_BLOCK_HELP,
  QUERY_FUNCTION_HELP,
  QUERY_FUNCTIONS_HELP,
  QUERY_HELP,
  QUERY_SIGNALS_HELP,
} from './query'
import { SIM_HELP, SIM_RUN_HELP, SIM_SUMMARY_HELP, SIM_TRACE_HELP } from './sim'

const HELP_BY_TOPIC: Record<string, string> = {
  '': OVERVIEW_HELP,
  sim: SIM_HELP,
  'sim run': SIM_RUN_HELP,
  'sim summary': SIM_SUMMARY_HELP,
  'sim trace': SIM_TRACE_HELP,
  eval: EVAL_HELP,
  'eval evaluate': EVAL_EVALUATE_HELP,
  'eval sweep': EVAL_SWEEP_HELP,
  check: CHECK_HELP,
  'check validate': CHECK_VALIDATE_HELP,
  'check pins': CHECK_PINS_HELP,
  'check order': CHECK_ORDER_HELP,
  'check layout': CHECK_LAYOUT_HELP,
  'check autolayout': CHECK_AUTOLAYOUT_HELP,
  query: QUERY_HELP,
  'query signals': QUERY_SIGNALS_HELP,
  'query functions': QUERY_FUNCTIONS_HELP,
  'query function': QUERY_FUNCTION_HELP,
  'query block': QUERY_BLOCK_HELP,
}

export function getHelp(topic: string[]): string {
  const key = topic.join(' ')
  const text = HELP_BY_TOPIC[key]
  if (text === undefined) {
    throw new CliUsageError(`未知帮助主题：${key || '(空)'}`)
  }
  return text
}

export function detectHelpRequest(argv: string[]): { help: string } | null {
  if (argv[0] === 'help') {
    return { help: getHelp(argv.slice(1).filter((token) => !token.startsWith('-'))) }
  }
  if (!argv.includes('--help') && !argv.includes('-h')) {
    return null
  }
  const topic: string[] = []
  for (const token of argv) {
    if (token.startsWith('-')) {
      break
    }
    topic.push(token)
    if (topic.length === 2) {
      break
    }
  }
  return { help: getHelp(topic) }
}
