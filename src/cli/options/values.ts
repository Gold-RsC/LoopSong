/** 参数层：单个命令行参数值的解析与校验。 */
import { parseOverrideValue } from './overrides'
import { CliUsageError } from './usage'

export function parseIntArg(value: string | undefined, name: string): number {
  if (value === undefined || !/^\d+$/.test(value)) {
    throw new CliUsageError(`${name} 需要正整数`)
  }
  const parsed = Number(value)
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    throw new CliUsageError(`${name} 需要正整数`)
  }
  return parsed
}

export function parseNonNegativeIntArg(value: string | undefined, name: string): number {
  if (value === undefined || !/^\d+$/.test(value)) {
    throw new CliUsageError(`${name} 需要非负整数`)
  }
  const parsed = Number(value)
  if (!Number.isSafeInteger(parsed) || parsed < 0) {
    throw new CliUsageError(`${name} 需要非负整数`)
  }
  return parsed
}

export function parseNonNegativeNumberArg(value: string | undefined, name: string): number {
  if (value === undefined) {
    throw new CliUsageError(`${name} 需要非负数值`)
  }
  const parsed = Number(value)
  if (!Number.isFinite(parsed) || parsed < 0) {
    throw new CliUsageError(`${name} 需要非负有限数值`)
  }
  return parsed
}

export function parseSeconds(value: string | undefined): number {
  if (value === undefined) {
    throw new CliUsageError('--seconds 需要数值')
  }
  const parsed = Number(value)
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new CliUsageError('--seconds 需要大于 0 的有限数值')
  }
  return parsed
}

export function parseInlineTimedEvent(
  raw: string,
  mode: 'tick' | 'seconds',
): { at: { tick: number } | { seconds: number }; path: string; value: unknown } {
  const colon = raw.indexOf(':')
  if (colon <= 0) {
    throw new CliUsageError(`--at-${mode} 格式应为 <${mode}>:<path>=<value>：${raw}`)
  }
  const whenRaw = raw.slice(0, colon).trim()
  const rest = raw.slice(colon + 1)
  const equals = rest.indexOf('=')
  if (equals <= 0) {
    throw new CliUsageError(`--at-${mode} 格式应为 <${mode}>:<path>=<value>：${raw}`)
  }
  const path = rest.slice(0, equals).trim()
  const value = parseOverrideValue(rest.slice(equals + 1))
  if (mode === 'tick') {
    if (!/^\d+$/.test(whenRaw)) {
      throw new CliUsageError(`--at-tick 的 tick 必须是非负整数：${raw}`)
    }
    const tick = Number(whenRaw)
    if (!Number.isSafeInteger(tick) || tick < 0) {
      throw new CliUsageError(`--at-tick 的 tick 必须是非负整数：${raw}`)
    }
    return { at: { tick }, path, value }
  }
  const seconds = Number(whenRaw)
  if (!Number.isFinite(seconds) || seconds < 0) {
    throw new CliUsageError(`--at-seconds 的秒数必须是非负有限数值：${raw}`)
  }
  return { at: { seconds }, path, value }
}
