import type { ScopeChannelFrame, ScopeFrame } from './types'

const CSV_TIME_DIGITS = 7
const TRIGGER_PRE_FRACTION = 0.3

export type ScopeTriggerMode = 'auto' | 'normal' | 'free'
export type ScopeTriggerEdge = 'rising' | 'falling'

export interface ScopeTriggerConfig {
  mode: ScopeTriggerMode
  edge: ScopeTriggerEdge
  level: number
  portId: string
  /** 两次有效触发之间的最小时间间隔（秒）；0 表示不做 holdoff */
  holdoffSeconds?: number
  /** 触发点前的窗口占比（0..0.99）；默认 0.3 */
  preFraction?: number
}

interface AcceptedTrigger {
  seq: number
  time: number
}

function emptyFrame(scopeId: string): ScopeFrame {
  return { scopeId, time: new Float32Array(0), channels: [], triggered: false }
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min
  return Math.min(max, Math.max(min, value))
}

export class ScopeBuffer {
  readonly size: number
  private readonly portIds: string[]
  private readonly connected: boolean[]
  private time: Float64Array
  private channels: Float64Array[]
  private writeIndex = 0
  private count = 0
  private totalSamples = 0
  private triggerConfigKey = ''
  private triggerProcessedSeq = 0
  private triggerLastAcceptedTime: number | null = null
  private acceptedTriggers: AcceptedTrigger[] = []

  constructor(size: number, portIds: string[], connected: boolean[]) {
    this.size = Math.max(100, Math.floor(size))
    this.portIds = portIds
    this.connected = connected
    this.time = new Float64Array(this.size)
    this.channels = portIds.map(() => new Float64Array(this.size))
  }

  reset(): void {
    this.time.fill(0)
    for (const channel of this.channels) {
      channel.fill(0)
    }
    this.writeIndex = 0
    this.count = 0
    this.totalSamples = 0
    this.resetTriggerState()
  }

  sample(time: number, inputs: Float64Array): void {
    this.time[this.writeIndex] = time
    for (let index = 0; index < this.channels.length; index += 1) {
      this.channels[index][this.writeIndex] = this.connected[index] ? inputs[index] : NaN
    }
    this.writeIndex = (this.writeIndex + 1) % this.size
    if (this.count < this.size) {
      this.count += 1
    }
    this.totalSamples += 1
  }

  getFrame(
    scopeId: string,
    timeWindow: number,
    tickRate: number,
    maxPoints: number,
    trigger: ScopeTriggerConfig,
  ): ScopeFrame {
    if (this.count === 0) {
      return emptyFrame(scopeId)
    }

    const requestedSamples = Math.max(1, Math.round(timeWindow * tickRate))
    const windowSamples = Math.min(requestedSamples, this.count)
    const preFraction = clamp(trigger.preFraction ?? TRIGGER_PRE_FRACTION, 0, 0.99)
    const preSamples = Math.min(
      Math.max(0, windowSamples - 1),
      Math.max(0, Math.floor(windowSamples * preFraction)),
    )
    const stride = Math.max(1, Math.ceil(windowSamples / maxPoints))
    const points = Math.ceil(windowSamples / stride)

    let triggerChannel = this.portIds.findIndex(
      (portId) => portId === trigger.portId && this.connected[this.portIds.indexOf(portId)],
    )
    if (triggerChannel < 0) {
      triggerChannel = this.connected.findIndex(Boolean)
    }

    const oldestSeq = this.totalSamples - this.count
    let startOffset = Math.max(0, this.count - windowSamples)
    let triggered = false

    if (trigger.mode !== 'free' && triggerChannel >= 0) {
      const selectedSeq = this.updateTriggerState(
        trigger,
        triggerChannel,
        preSamples,
        points,
        stride,
      )
      if (selectedSeq != null) {
        startOffset = selectedSeq - preSamples - oldestSeq
        triggered = true
      }
      if (!triggered && trigger.mode === 'normal') {
        return emptyFrame(scopeId)
      }
    }

    const channelIndices: number[] = []
    for (let channel = 0; channel < this.channels.length; channel += 1) {
      if (this.connected[channel]) {
        channelIndices.push(channel)
      }
    }

    const timeOut = new Float32Array(points)
    const channelOut: ScopeChannelFrame[] = channelIndices.map((channel) => ({
      portId: this.portIds[channel],
      data: new Float32Array(points),
    }))

    for (let point = 0; point < points; point += 1) {
      const sourceIndex = this.physicalIndex(startOffset + point * stride)
      timeOut[point] = this.time[sourceIndex]
      for (let output = 0; output < channelIndices.length; output += 1) {
        channelOut[output].data[point] = this.channels[channelIndices[output]][sourceIndex]
      }
    }

    return { scopeId, time: timeOut, channels: channelOut, triggered }
  }

  toCsv(): string {
    const connectedIndices: number[] = []
    for (let index = 0; index < this.connected.length; index += 1) {
      if (this.connected[index]) {
        connectedIndices.push(index)
      }
    }

    const header = ['time', ...connectedIndices.map((index) => this.portIds[index])].join(',')
    if (this.count === 0) {
      return `${header}\n`
    }

    const rows: string[] = [header]
    const oldestIndex = (this.writeIndex - this.count + this.size) % this.size
    for (let offset = 0; offset < this.count; offset += 1) {
      const index = (oldestIndex + offset) % this.size
      const values = [this.time[index].toFixed(CSV_TIME_DIGITS)]
      for (const channel of connectedIndices) {
        values.push(this.channels[channel][index].toPrecision(9))
      }
      rows.push(values.join(','))
    }
    return `${rows.join('\n')}\n`
  }

  private resetTriggerState(): void {
    this.triggerConfigKey = ''
    this.triggerProcessedSeq = 0
    this.triggerLastAcceptedTime = null
    this.acceptedTriggers = []
  }

  private indexForSeq(seq: number): number {
    const offset = this.writeIndex - (this.totalSamples - seq)
    return ((offset % this.size) + this.size) % this.size
  }

  /**
   * 顺序扫描新采样并维护带 holdoff 的触发序列：
   * - 触发配置 / 预处理比例变化时，从当前缓冲区最旧样本重建触发历史；
   * - 触发间隔小于 holdoff 的边沿被忽略；
   * - 返回仍可构成完整显示窗口的最新有效触发的绝对序号。
   */
  private updateTriggerState(
    trigger: ScopeTriggerConfig,
    triggerChannel: number,
    preSamples: number,
    points: number,
    stride: number,
  ): number | null {
    const oldestSeq = this.totalSamples - this.count
    const holdoffSeconds = Math.max(0, trigger.holdoffSeconds ?? 0)
    const configKey = [
      trigger.mode,
      trigger.edge,
      trigger.level,
      triggerChannel,
      holdoffSeconds,
      preSamples,
    ].join('|')

    if (this.triggerConfigKey !== configKey || this.triggerProcessedSeq < oldestSeq) {
      this.triggerConfigKey = configKey
      this.triggerProcessedSeq = oldestSeq
      this.triggerLastAcceptedTime = null
      this.acceptedTriggers = []
    }

    const minimumDisplaySeq = oldestSeq + preSamples
    if (this.acceptedTriggers.length > 0) {
      let cut = 0
      while (
        cut < this.acceptedTriggers.length &&
        this.acceptedTriggers[cut].seq < minimumDisplaySeq
      ) {
        cut += 1
      }
      if (cut > 0) {
        this.acceptedTriggers.splice(0, cut)
      }
    }

    const channel = this.channels[triggerChannel]
    let previousValue = Number.NaN
    const firstSeq = Math.max(this.triggerProcessedSeq, oldestSeq)
    if (this.triggerProcessedSeq > oldestSeq) {
      const previousIndex = this.indexForSeq(this.triggerProcessedSeq - 1)
      previousValue = channel[previousIndex]
    }

    for (let seq = firstSeq; seq < this.totalSamples; seq += 1) {
      const index = this.indexForSeq(seq)
      const value = channel[index]
      if (Number.isFinite(previousValue) && Number.isFinite(value)) {
        const matches =
          trigger.edge === 'rising'
            ? previousValue < trigger.level && value >= trigger.level
            : previousValue > trigger.level && value <= trigger.level
        if (matches) {
          const time = this.time[index]
          const holdoffSatisfied =
            this.triggerLastAcceptedTime == null ||
            holdoffSeconds <= 0 ||
            time - this.triggerLastAcceptedTime >= holdoffSeconds - 1e-12
          if (holdoffSatisfied) {
            this.triggerLastAcceptedTime = time
            if (seq >= minimumDisplaySeq) {
              this.acceptedTriggers.push({ seq, time })
            }
          }
        }
      }
      previousValue = value
    }
    this.triggerProcessedSeq = this.totalSamples

    const lastSeq = this.totalSamples - 1
    for (let index = this.acceptedTriggers.length - 1; index >= 0; index -= 1) {
      const triggerSeq = this.acceptedTriggers[index].seq
      const startSeq = triggerSeq - preSamples
      const endSeq = startSeq + (points - 1) * stride
      if (startSeq >= oldestSeq && endSeq <= lastSeq) {
        return triggerSeq
      }
    }
    return null
  }

  private physicalIndex(offset: number): number {
    const oldest = (this.writeIndex - this.count + this.size) % this.size
    return (oldest + offset) % this.size
  }
}
