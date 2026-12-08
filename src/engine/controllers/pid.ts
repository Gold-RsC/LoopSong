import { paramBoolean, paramNumber, paramString } from '../params'

export class PidController {
  private readonly params: Record<string, unknown>
  private integral = 0
  private derivative = 0
  private previousError = 0
  private previousMeasurement = 0
  private first = true

  constructor(params: Record<string, unknown>) {
    this.params = params
    this.reset()
  }

  reset(): void {
    this.integral = 0
    this.derivative = 0
    this.previousError = 0
    this.previousMeasurement = 0
    this.first = true
  }

  syncParams(): void {
    // PID 参数在每步读取，无需预计算
  }

  step(error: number, measurement: number, feedforward: number, dt: number): number {
    const kp = paramNumber(this.params, 'kp', 1)
    const ki = paramNumber(this.params, 'ki', 0)
    const kd = paramNumber(this.params, 'kd', 0)
    const tf = Math.max(0, paramNumber(this.params, 'tf', 0))
    const outMin = paramNumber(this.params, 'outMin', -10)
    const outMax = paramNumber(this.params, 'outMax', 10)
    const antiWindup = paramString(this.params, 'antiWindup', 'none')
    const kb = paramNumber(this.params, 'kb', 0)
    const derivativeMode = paramString(this.params, 'derivativeMode', 'error')
    const ffEnabled = paramBoolean(this.params, 'ffEnabled', false)

    const proportional = kp * error
    const candidateIntegral = this.integral + ki * error * dt

    let derivativeRaw = 0
    if (!this.first) {
      if (derivativeMode === 'measurement') {
        derivativeRaw = (-kd * (measurement - this.previousMeasurement)) / dt
      } else {
        derivativeRaw = (kd * (error - this.previousError)) / dt
      }
      if (!Number.isFinite(derivativeRaw)) {
        derivativeRaw = 0
      }
    }

    const alpha = tf > 0 ? dt / (tf + dt) : 1
    this.derivative += alpha * (derivativeRaw - this.derivative)

    const ff = ffEnabled ? feedforward : 0
    const rawOutput = proportional + candidateIntegral + this.derivative + ff
    const output = Math.min(outMax, Math.max(outMin, rawOutput))
    const saturated = output !== rawOutput

    let integral = candidateIntegral
    if (saturated) {
      if (antiWindup === 'conditional') {
        if (error * (rawOutput - output) > 0) {
          integral = this.integral
        }
      } else if (antiWindup === 'backcalc') {
        integral = candidateIntegral + kb * (output - rawOutput) * dt
      }
    }
    this.integral = integral

    this.previousError = error
    this.previousMeasurement = measurement
    this.first = false

    return output
  }
}
