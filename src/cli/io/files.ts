/** IO 层：testbench / 事件文件读取、JSON 写出与查询结果输出。 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { eventScheduleSchema, type SimulationEvent } from '../../schema/events'
import { testbenchSchema, type TestbenchConfig } from '../../schema/testbench'
import type { CliOptions } from '../options/types'

export function writeJsonFile(path: string, payload: unknown): boolean {
  try {
    mkdirSync(dirname(resolve(path)), { recursive: true })
    writeFileSync(path, `${JSON.stringify(payload, null, 2)}\n`, 'utf8')
    return true
  } catch (error) {
    console.error(`写入 JSON 失败：${error instanceof Error ? error.message : String(error)}`)
    return false
  }
}

export function loadTestbenchFile(path: string): TestbenchConfig {
  let text: string
  try {
    text = readFileSync(resolve(path), 'utf8')
  } catch (error) {
    throw new Error(
      `读取 testbench 文件失败：${error instanceof Error ? error.message : String(error)}`,
      { cause: error },
    )
  }
  let raw: unknown
  try {
    raw = JSON.parse(text) as unknown
  } catch (error) {
    throw new Error(
      `testbench 文件不是合法的 JSON：${error instanceof Error ? error.message : String(error)}`,
      { cause: error },
    )
  }
  const parsed = testbenchSchema.safeParse(raw)
  if (!parsed.success) {
    const messages = parsed.error.issues.map((issue) => {
      const prefix = issue.path.length > 0 ? `${issue.path.join('.')}: ` : ''
      return `${prefix}${issue.message}`
    })
    throw new Error(`testbench 文件格式错误：${messages.join('；')}`)
  }
  return parsed.data
}

export function loadEventScheduleFile(path: string): SimulationEvent[] {
  let text: string
  try {
    text = readFileSync(resolve(path), 'utf8')
  } catch (error) {
    throw new Error(`读取事件文件失败：${error instanceof Error ? error.message : String(error)}`, {
      cause: error,
    })
  }
  const stripped = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text
  let raw: unknown
  try {
    raw = JSON.parse(stripped) as unknown
  } catch (error) {
    throw new Error(
      `事件文件不是合法的 JSON：${error instanceof Error ? error.message : String(error)}`,
      { cause: error },
    )
  }
  const parsed = eventScheduleSchema.safeParse(raw)
  if (!parsed.success) {
    const messages = parsed.error.issues.map((issue) => {
      const prefix = issue.path.length > 0 ? `${issue.path.join('.')}: ` : ''
      return `${prefix}${issue.message}`
    })
    throw new Error(`事件文件格式错误：${messages.join('；')}`)
  }
  return parsed.data.events
}

export function emitQueryResult(
  payload: unknown,
  options: CliOptions,
  human?: (payload: unknown) => void,
): boolean {
  if (options.jsonPath) {
    if (!writeJsonFile(options.jsonPath, payload)) {
      return false
    }
    if (!options.quiet) {
      console.log(`JSON：${resolve(options.jsonPath)}`)
    }
    return true
  }
  if (options.quiet || !human) {
    console.log(JSON.stringify(payload, null, 2))
    return true
  }
  human(payload)
  return true
}
