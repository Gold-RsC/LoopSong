import { paramBoolean, paramNumber, paramString } from '../params'

/**
 * 与 STM32 模板 `control/common/pid` 的增量式 PI 保持同步：
 *   Δu = Kp·(e[n] − e[n−1]) + Ki·e[n]
 *   u[n] = clamp(u[n−1] + Δu, out_min, out_max)
 *
 * 增量式的状态就是被限幅的输出，本身不会积分饱和。
 * PID/PD 在此基础上加入二阶差分微分项（可选一阶低通）；
 * P-only 使用位置式直接输出 Kp·e。
 */
export class PidController {
  private readonly params: Record<string, unknown>
  private readonly incremental: boolean
  private previousError = 0
  private previousError2 = 0
  private previousMeasurement = 0
  private previousMeasurement2 = 0
  private derivativeFiltered = 0
  private previousDerivativeFiltered = 0
  private previousFeedforward = 0
  private output = 0
  private first = true

  constructor(params: Record<string, unknown>, incremental: boolean) {
    this.params = params
    this.incremental = incremental
    this.reset()
  }

  reset(): void {
    this.previousError = 0
    this.previousError2 = 0
    this.previousMeasurement = 0
    this.previousMeasurement2 = 0
    this.derivativeFiltered = 0
    this.previousDerivativeFiltered = 0
    this.previousFeedforward = 0
    this.output = paramNumber(this.params, 'initialOutput', 0)
    this.first = true
  }

  syncParams(): void {
    // 参数在每步读取，无需预计算
  }

  step(error: number, measurement: number, feedforward: number, dt: number): number {
    const kp = paramNumber(this.params, 'kp', 1)
    const ki = paramNumber(this.params, 'ki', 0)
    const kd = paramNumber(this.params, 'kd', 0)
    const tf = Math.max(0, paramNumber(this.params, 'tf', 0))
    const outMin = paramNumber(this.params, 'outMin', -10)
    const outMax = paramNumber(this.params, 'outMax', 10)
    const derivativeMode = paramString(this.params, 'derivativeMode', 'error')
    const ffEnabled = paramBoolean(this.params, 'ffEnabled', false)
    const ff = ffEnabled ? feedforward : 0

    if (!this.incremental) {
      // P-only：位置式比例控制
      this.output = Math.min(outMax, Math.max(outMin, kp * error + ff))
      return this.output
    }

    let delta = kp * (error - this.previousError) + ki * error

    if (kd !== 0 && !this.first) {
      const derivativeRaw =
        derivativeMode === 'measurement'
          ? -kd * (measurement - 2 * this.previousMeasurement + this.previousMeasurement2)
          : kd * (error - 2 * this.previousError + this.previousError2)
      const alpha = tf > 0 ? dt / (tf + dt) : 1
      this.derivativeFiltered += alpha * (derivativeRaw - this.derivativeFiltered)
      delta += this.derivativeFiltered - this.previousDerivativeFiltered
    }

    if (ffEnabled) {
      delta += ff - this.previousFeedforward
    }

    this.output = Math.min(outMax, Math.max(outMin, this.output + delta))

    this.previousError2 = this.previousError
    this.previousError = error
    this.previousMeasurement2 = this.previousMeasurement
    this.previousMeasurement = measurement
    this.previousDerivativeFiltered = this.derivativeFiltered
    this.previousFeedforward = ff
    this.first = false

    return this.output
  }
}
