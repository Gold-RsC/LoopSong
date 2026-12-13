/**
 * 纵轴刻度格式化：根据刻度间距增加小数位，避免 45.4 / 45.44 / 45.446
 * 被统一四舍五入成多个「45」。末尾多余的 0 会去掉。
 */
export function formatAxisTick(value: number, increment: number): string {
  if (!Number.isFinite(value)) {
    return ''
  }
  const magnitude = Math.abs(value)
  if (magnitude !== 0 && (magnitude >= 1e6 || magnitude < 1e-3)) {
    return value.toExponential(2)
  }
  let decimals = 0
  if (Number.isFinite(increment) && increment > 0) {
    decimals = Math.min(8, Math.max(0, Math.ceil(-Math.log10(increment))))
  }
  const fixed = value.toFixed(decimals)
  if (!fixed.includes('.')) {
    return fixed
  }
  return fixed.replace(/0+$/, '').replace(/\.$/, '')
}
