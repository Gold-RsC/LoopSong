/**
 * 示波器读数格式化：统一自适应单位与有效数字。
 */

export const EMPTY_READOUT = '—'

export function formatSig(value: number | null | undefined, digits = 5): string {
  if (value == null || !Number.isFinite(value)) {
    return EMPTY_READOUT
  }
  if (value === 0) {
    return '0'
  }
  const magnitude = Math.abs(value)
  if (magnitude >= 1e6 || magnitude < 1e-3) {
    const [mantissa, exponent] = value.toExponential(Math.max(0, digits - 1)).split('e')
    const trimmed = mantissa.includes('.')
      ? mantissa.replace(/0+$/, '').replace(/\.$/, '')
      : mantissa
    return `${trimmed}e${Number(exponent)}`
  }
  return Number(value.toPrecision(digits)).toString()
}

export function formatValue(value: number | null | undefined, digits = 5): string {
  return formatSig(value, digits)
}

export function formatTime(seconds: number | null | undefined, digits = 5): string {
  if (seconds == null || !Number.isFinite(seconds)) {
    return EMPTY_READOUT
  }
  const magnitude = Math.abs(seconds)
  if (magnitude === 0) {
    return '0 s'
  }
  if (magnitude < 1e-6) {
    return `${formatSig(seconds * 1e9, digits)} ns`
  }
  if (magnitude < 1e-3) {
    return `${formatSig(seconds * 1e6, digits)} µs`
  }
  if (magnitude < 1) {
    return `${formatSig(seconds * 1e3, digits)} ms`
  }
  return `${formatSig(seconds, digits)} s`
}

export function formatFrequency(hz: number | null | undefined, digits = 5): string {
  if (hz == null || !Number.isFinite(hz)) {
    return EMPTY_READOUT
  }
  const magnitude = Math.abs(hz)
  if (magnitude >= 1e6) {
    return `${formatSig(hz / 1e6, digits)} MHz`
  }
  if (magnitude >= 1e3) {
    return `${formatSig(hz / 1e3, digits)} kHz`
  }
  return `${formatSig(hz, digits)} Hz`
}

/**
 * 测量弹窗用高精度频率格式：自动 Hz / kHz / MHz，固定保留 decimals 位小数。
 */
export function formatFrequencyPrecise(hz: number | null | undefined, decimals = 6): string {
  if (hz == null || !Number.isFinite(hz)) {
    return EMPTY_READOUT
  }
  const magnitude = Math.abs(hz)
  if (magnitude >= 1e6) {
    return `${(hz / 1e6).toFixed(decimals)} MHz`
  }
  if (magnitude >= 1e3) {
    return `${(hz / 1e3).toFixed(decimals)} kHz`
  }
  return `${hz.toFixed(decimals)} Hz`
}

/**
 * 测量弹窗用高精度时间格式：自动 ns / µs / ms / s，固定保留 decimals 位小数。
 */
export function formatTimePrecise(seconds: number | null | undefined, decimals = 6): string {
  if (seconds == null || !Number.isFinite(seconds)) {
    return EMPTY_READOUT
  }
  const magnitude = Math.abs(seconds)
  if (magnitude === 0) {
    return `${(0).toFixed(decimals)} s`
  }
  if (magnitude < 1e-6) {
    return `${(seconds * 1e9).toFixed(decimals)} ns`
  }
  if (magnitude < 1e-3) {
    return `${(seconds * 1e6).toFixed(decimals)} µs`
  }
  if (magnitude < 1) {
    return `${(seconds * 1e3).toFixed(decimals)} ms`
  }
  return `${seconds.toFixed(decimals)} s`
}
