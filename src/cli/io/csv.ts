/** IO 层：CSV 写出与数值 / 测量摘要格式化。 */
import { closeSync, mkdirSync, openSync, writeSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import type { SignalSummary } from '../../engine/signalSummary'
import type { SignalRef } from '../options/types'

function csvEscape(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value
}

export function csvNumber(value: number): string {
  if (Number.isNaN(value)) {
    return 'NaN'
  }
  if (value === Number.POSITIVE_INFINITY) {
    return 'Infinity'
  }
  if (value === Number.NEGATIVE_INFINITY) {
    return '-Infinity'
  }
  if (value === 0) {
    return '0'
  }
  return value.toPrecision(9)
}

function formatOptionalNumber(value: number | null): string {
  return value === null ? '—' : csvNumber(value)
}

export function formatSummaryLine(label: string, summary: SignalSummary): string {
  const frequency = summary.frequencyHz === null ? '—' : `${csvNumber(summary.frequencyHz)}Hz`
  const thd = summary.thdPercent === null ? '—' : `${csvNumber(summary.thdPercent)}%`
  return `${label}：min=${formatOptionalNumber(summary.min)} max=${formatOptionalNumber(
    summary.max,
  )} mean=${formatOptionalNumber(summary.mean)} rms=${formatOptionalNumber(
    summary.rms,
  )} AC有效值=${formatOptionalNumber(summary.acRms)} 峰峰值=${formatOptionalNumber(
    summary.peakToPeak,
  )} 峰值=${formatOptionalNumber(summary.absoluteMax)} 波峰因数=${formatOptionalNumber(
    summary.crestFactor,
  )} 频率=${frequency} THD=${thd} 首值=${formatOptionalNumber(
    summary.first,
  )} 末值=${formatOptionalNumber(summary.last)}`
}

export class CsvWriter {
  private fd: number
  private rows = 0
  private buffer: string[] = []
  private bufferLength = 0

  constructor(
    path: string,
    private readonly signals: SignalRef[],
  ) {
    mkdirSync(dirname(resolve(path)), { recursive: true })
    this.fd = openSync(path, 'w')
    this.writeLine(['tick', 'time', ...signals.map((signal) => signal.label)])
  }

  writeSample(tick: number, time: number): void {
    const values = [String(tick), time.toFixed(7)]
    for (const signal of this.signals) {
      values.push(csvNumber(signal.block.outputValues[signal.portIndex]))
    }
    this.writeLine(values)
    this.rows += 1
  }

  close(): number {
    this.flush()
    closeSync(this.fd)
    return this.rows
  }

  private writeLine(values: string[]): void {
    const line = `${values.map(csvEscape).join(',')}\n`
    this.buffer.push(line)
    this.bufferLength += line.length
    if (this.buffer.length >= 512 || this.bufferLength >= 65536) {
      this.flush()
    }
  }

  private flush(): void {
    if (this.buffer.length === 0) {
      return
    }
    writeSync(this.fd, this.buffer.join(''))
    this.buffer = []
    this.bufferLength = 0
  }
}

export function formatFinalValues(signals: SignalRef[]): Record<string, number> {
  const values: Record<string, number> = {}
  for (const signal of signals) {
    values[signal.label] = signal.block.outputValues[signal.portIndex]
  }
  return values
}
