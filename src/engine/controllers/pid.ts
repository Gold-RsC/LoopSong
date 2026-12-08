import { paramBoolean, paramNumber, paramString } from '../params'

/**
 * 与 STM32 模板 `control/common/pid` 的增量式 PI 保持同步：
 *   Δu = Kp·(e[n] − e[n−1]) + Ki·e[n]
 *   u[n] = clamp(u[n−1] + Δu, out_min, out_max)
 *
 * 增量式的状态就是被限幅的输出，本身不会积分饱和。
 * PID/PD 在此基础上加入微分项：D = Kd·de/dt（可选一阶低通），
 * 增量输出累加 ΔD；P-only 使用位置式直接输出 Kp·e。
 */
export class PidController {
  private readonly params: Record<string, unknown>
  private readonly incremental: boolean
  private previousError = 0
  private previousMeasurement = 0
  private derivativeRate = 0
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
    this.previousMeasurement = 0
    this.derivativeRate = 0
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
      // D = Kd·de/dt（可对 -y），低通后按 ΔD 累加，保持增量结构
      const derivativeRaw =
        derivativeMode === 'measurement'
          ? -(measurement - this.previousMeasurement) / dt
          : (error - this.previousError) / dt
      const alpha = tf > 0 ? dt / (tf + dt) : 1
      const nextRate = this.derivativeRate + alpha * (derivativeRaw - this.derivativeRate)
      delta += kd * (nextRate - this.derivativeRate)
      this.derivativeRate = nextRate
    }

    if (ffEnabled) {
      delta += ff - this.previousFeedforward
    }

    this.output = Math.min(outMax, Math.max(outMin, this.output + delta))

    this.previousError = error
    this.previousMeasurement = measurement
    this.previousFeedforward = ff
    this.first = false

    return this.output
  }
}
