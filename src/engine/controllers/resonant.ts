import { paramBoolean, paramNumber } from '../params'

const TWO_PI = Math.PI * 2

export type ResonantKind = 'pr' | 'qpr'

/**
 * PR / QPR 的 Tustin 离散实现。
 * - PR: G(s) = Kp + 2·Kr·s / (s² + w0²)
 * - QPR: G(s) = Kp + 2·Kr·wc·s / (s² + 2·wc·s + w0²)
 */
export class ResonantController {
  private readonly params: Record<string, unknown>
  private readonly kind: ResonantKind
  private readonly tickRate: number
  private readonly period: number
  private b0 = 0
  private b2 = 0
  private a1 = 0
  private a2 = 1
  private e1 = 0
  private e2 = 0
  private y1 = 0
  private y2 = 0

  constructor(
    params: Record<string, unknown>,
    kind: ResonantKind,
    tickRate: number,
    period: number,
  ) {
    this.params = params
    this.kind = kind
    this.tickRate = tickRate
    this.period = period
    this.syncParams()
    this.reset()
  }

  reset(): void {
    this.e1 = 0
    this.e2 = 0
    this.y1 = 0
    this.y2 = 0
  }

  syncParams(): void {
    const fs = this.tickRate / this.period
    const k = 2 * fs
    const f0 = Math.max(0, paramNumber(this.params, 'f0', 50))
    const w0 = TWO_PI * f0
    const kr = paramNumber(this.params, 'kr', 0)

    if (this.kind === 'pr') {
      const denominator = k * k + w0 * w0
      this.b0 = (2 * kr * k) / denominator
      this.b2 = -this.b0
      this.a1 = (2 * (w0 * w0 - k * k)) / denominator
      this.a2 = 1
    } else {
      const wcHz = Math.max(0, paramNumber(this.params, 'wc', 5))
      const wc = TWO_PI * wcHz
      const denominator = k * k + 2 * wc * k + w0 * w0
      this.b0 = (2 * kr * wc * k) / denominator
      this.b2 = -this.b0
      this.a1 = (2 * (w0 * w0 - k * k)) / denominator
      this.a2 = (k * k - 2 * wc * k + w0 * w0) / denominator
    }
  }

  step(error: number, feedforward: number): number {
    const resonant = this.b0 * error + this.b2 * this.e2 - this.a1 * this.y1 - this.a2 * this.y2
    const kp = paramNumber(this.params, 'kp', 0)
    const ffEnabled = paramBoolean(this.params, 'ffEnabled', false)
    const outMin = paramNumber(this.params, 'outMin', -10)
    const outMax = paramNumber(this.params, 'outMax', 10)

    // 与模板 QPR_Update 一致：谐振状态每拍更新，仅对输出限幅
    this.e2 = this.e1
    this.e1 = error
    this.y2 = this.y1
    this.y1 = resonant

    const rawOutput = kp * error + resonant + (ffEnabled ? feedforward : 0)
    return Math.min(outMax, Math.max(outMin, rawOutput))
  }
}
