import type { ScopeChannelFrame, ScopeFrame } from './types'

const CSV_TIME_DIGITS = 7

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

  getFrame(scopeId: string, timeWindow: number, maxPoints: number): ScopeFrame {
    if (this.count === 0) {
      return { scopeId, time: new Float32Array(0), channels: [] }
    }

    const endIndex = (this.writeIndex - 1 + this.size) % this.size
    const endTime = this.time[endIndex]
    const startTime = endTime - Math.max(0, timeWindow)

    let windowCount = 0
    for (let offset = 0; offset < this.count; offset += 1) {
      const index = (endIndex - offset + this.size) % this.size
      if (this.time[index] < startTime) {
        break
      }
      windowCount += 1
    }

    if (windowCount === 0) {
      return { scopeId, time: new Float32Array(0), channels: [] }
    }

    const stride = Math.max(1, Math.ceil(windowCount / maxPoints))
    const points = Math.ceil(windowCount / stride)
    const oldestIndex = (endIndex - (windowCount - 1) + this.size) % this.size

    const timeOut = new Float32Array(points)
    const channelOut: ScopeChannelFrame[] = []
    for (let channel = 0; channel < this.channels.length; channel += 1) {
      if (this.connected[channel]) {
        channelOut.push({ portId: this.portIds[channel], data: new Float32Array(points) })
      }
    }

    for (let point = 0; point < points; point += 1) {
      const sourceIndex = (oldestIndex + point * stride) % this.size
      timeOut[point] = this.time[sourceIndex]
      let outputChannel = 0
      for (let channel = 0; channel < this.channels.length; channel += 1) {
        if (this.connected[channel]) {
          channelOut[outputChannel].data[point] = this.channels[channel][sourceIndex]
          outputChannel += 1
        }
      }
    }

    return { scopeId, time: timeOut, channels: channelOut }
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
}
