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
}

function emptyFrame(scopeId: string): ScopeFrame {
  return { scopeId, time: new Float32Array(0), channels: [], triggered: false }
}

export class ScopeBuffer {
  readonly size: number
  private readonly portIds: string[]
  private readonly connected: boolean[]
  private time: Float64Array
  private channels: Float64Array[]
  private writeIndex = 0
  private count = 0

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
    const preSamples = Math.max(1, Math.floor(windowSamples * TRIGGER_PRE_FRACTION))
    const postSamples = windowSamples - preSamples

    let triggerChannel = this.portIds.findIndex(
      (portId) => portId === trigger.portId && this.connected[this.portIds.indexOf(portId)],
    )
    if (triggerChannel < 0) {
      triggerChannel = this.connected.findIndex(Boolean)
    }

    let startOffset = Math.max(0, this.count - windowSamples)
    let triggered = false

    if (trigger.mode !== 'free' && triggerChannel >= 0) {
      for (let offset = this.count - 1 - postSamples; offset >= preSamples; offset -= 1) {
        const index = this.physicalIndex(offset)
        const previousIndex = this.physicalIndex(offset - 1)
        const previous = this.channels[triggerChannel][previousIndex]
        const current = this.channels[triggerChannel][index]
        if (!Number.isFinite(previous) || !Number.isFinite(current)) {
          continue
        }
        const matches =
          trigger.edge === 'rising'
            ? previous < trigger.level && current >= trigger.level
            : previous > trigger.level && current <= trigger.level
        if (matches) {
          startOffset = offset - preSamples
          triggered = true
          break
        }
      }

      if (!triggered && trigger.mode === 'normal') {
        return emptyFrame(scopeId)
      }
    }

    const stride = Math.max(1, Math.ceil(windowSamples / maxPoints))
    const points = Math.ceil(windowSamples / stride)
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

  private physicalIndex(offset: number): number {
    const oldest = (this.writeIndex - this.count + this.size) % this.size
    return (oldest + offset) % this.size
  }
}
