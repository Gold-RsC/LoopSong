import { interpolateSample, type ChannelMeasurement, type SelectionResult } from './scopeAnalysis'
import {
  formatFrequency,
  formatFrequencyPrecise,
  formatSig,
  formatTime,
  formatTimePrecise,
  formatValue,
} from './scopeFormat'

export interface ReadoutSeries {
  key: string
  label: string
  color?: string
}

export interface HoverSummaryInput {
  time: number
  yValue: number
  values: Array<number | null>
  sampleIndex?: number
  tick?: number
}

const CSV_TIME_DIGITS = 7
const CSV_VALUE_DIGITS = 9

function csvHeaderCell(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value
}

function csvValue(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) {
    return 'NaN'
  }
  return value.toPrecision(CSV_VALUE_DIGITS)
}

/**
 * 导出示波器窗口 CSV；指定 start/end 时导出该区间（含区间端点的插值行）。
 */
export function buildScopeCsv(
  time: ReadonlyArray<number>,
  channels: ReadonlyArray<ReadonlyArray<number>>,
  headers: ReadonlyArray<string>,
  startTime?: number,
  endTime?: number,
): string {
  const header = ['time', ...headers.map(csvHeaderCell)].join(',')
  if (time.length === 0) {
    return `${header}\n`
  }

  const rows: string[] = []
  const pushRow = (t: number, values: Array<number | null>) => {
    rows.push([t.toFixed(CSV_TIME_DIGITS), ...values.map(csvValue)].join(','))
  }

  const hasRange =
    startTime != null && endTime != null && Number.isFinite(startTime) && Number.isFinite(endTime)

  if (!hasRange) {
    for (let index = 0; index < time.length; index += 1) {
      pushRow(
        time[index],
        channels.map((channel) => channel[index]),
      )
    }
    return `${header}\n${rows.join('\n')}\n`
  }

  const from = Math.min(startTime, endTime)
  const to = Math.max(startTime, endTime)
  const first = time[0]
  const last = time[time.length - 1]
  if (to < first || from > last) {
    return `${header}\n`
  }

  const pushInterpolated = (t: number) => {
    if (t < first || t > last) return
    pushRow(
      t,
      channels.map((channel) => interpolateSample(time, channel, t)),
    )
  }

  if (from >= first && from <= last) {
    pushInterpolated(from)
  }
  for (let index = 0; index < time.length; index += 1) {
    const t = time[index]
    if (t > from && t < to) {
      pushRow(
        t,
        channels.map((channel) => channel[index]),
      )
    }
  }
  if (to !== from && to >= first && to <= last) {
    pushInterpolated(to)
  }

  return `${header}\n${rows.length > 0 ? `${rows.join('\n')}\n` : ''}`
}

export function formatSelectionSummary(
  selection: SelectionResult,
  series: ReadoutSeries[],
): string {
  const lines = [
    `区间 A ${formatTime(selection.start)} → B ${formatTime(selection.end)}`,
    `Δt ${formatTime(selection.delta)} · 1/Δt ${formatFrequency(selection.reciprocalHz)}`,
  ]
  selection.channels.forEach((channel, index) => {
    const label = series[index]?.label ?? `ch${index + 1}`
    lines.push(
      `${label}: A ${formatValue(channel.start)} → B ${formatValue(channel.end)} · Δ ${formatValue(
        channel.change,
      )} · 最小 ${formatValue(channel.min)} · 最大 ${formatValue(
        channel.max,
      )} · 平均 ${formatValue(channel.mean)} · RMS ${formatValue(channel.rms)}`,
    )
  })
  return lines.join('\n')
}

export function formatHoverSummary(hover: HoverSummaryInput, series: ReadoutSeries[]): string {
  const lines = [`t ${formatTime(hover.time)} · y ${formatValue(hover.yValue)}`]
  if (hover.sampleIndex != null) {
    const tickPart = hover.tick != null ? ` · tick ${hover.tick}` : ''
    lines.push(`样本 #${hover.sampleIndex}${tickPart}`)
  }
  series.forEach((entry, index) => {
    lines.push(`${entry.label}: ${formatValue(hover.values[index])}`)
  })
  return lines.join('\n')
}

export function formatMeasurementSummary(
  measurements: ChannelMeasurement[],
  series: ReadoutSeries[],
): string {
  const lines: string[] = []
  measurements.forEach((measurement, index) => {
    const label = series[index]?.label ?? `ch${index + 1}`
    lines.push(
      `${label}: 频率 ${formatFrequencyPrecise(measurement.frequencyHz)} · 周期 ${formatTimePrecise(
        measurement.periodSeconds,
      )} · 最大 ${formatSig(measurement.max, 6)} · 最小 ${formatSig(
        measurement.min,
        6,
      )} · 峰峰值 ${formatSig(measurement.peakToPeak, 6)} · 均值 ${formatSig(
        measurement.mean,
        6,
      )} · RMS ${formatSig(measurement.rms, 6)}`,
    )
  })
  return lines.join('\n')
}
