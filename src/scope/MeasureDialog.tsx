import { useEffect, useMemo, useState } from 'react'
import { analyzeHarmonics, measureChannels, type ChannelMeasurement } from './scopeAnalysis'
import { formatMeasurementSummary, type ReadoutSeries } from './scopeExport'
import {
  EMPTY_READOUT,
  formatFrequencyPrecise,
  formatSig,
  formatTime,
  formatTimePrecise,
} from './scopeFormat'

export interface ScopeMeasureSnapshot {
  time: number[]
  channels: number[][]
  series: ReadoutSeries[]
  timeWindow: number
}

interface MeasureDialogProps {
  snapshot: ScopeMeasureSnapshot
  onClose: () => void
  onCopyText: (text: string, successMessage?: string) => void
}

function formatFrequencyInput(hz: number | null): string {
  if (hz == null || !Number.isFinite(hz)) {
    return ''
  }
  return String(Number(hz.toPrecision(10)))
}

function valueCell(measurement: ChannelMeasurement, key: keyof ChannelMeasurement): string {
  return formatSig(measurement[key], 6)
}

export default function MeasureDialog({ snapshot, onClose, onCopyText }: MeasureDialogProps) {
  const measurements = useMemo(() => measureChannels(snapshot.time, snapshot.channels), [snapshot])
  const initialKey = snapshot.series[0]?.key ?? ''

  const detectedFrequency = (key: string): number | null => {
    const index = snapshot.series.findIndex((entry) => entry.key === key)
    return measurements[index]?.frequencyHz ?? null
  }

  const [harmonicKey, setHarmonicKey] = useState(initialKey)
  const [fundamentalText, setFundamentalText] = useState(() =>
    formatFrequencyInput(detectedFrequency(initialKey)),
  )

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [onClose])

  const harmonicIndex = Math.max(
    0,
    snapshot.series.findIndex((entry) => entry.key === harmonicKey),
  )
  const harmonicSeries = snapshot.series[harmonicIndex]
  const detectedHz = detectedFrequency(harmonicKey)
  const parsedFundamental = Number(fundamentalText)
  const fundamentalHz =
    fundamentalText.trim() !== '' && Number.isFinite(parsedFundamental) && parsedFundamental > 0
      ? parsedFundamental
      : null

  const harmonic = useMemo(() => {
    if (fundamentalHz == null || snapshot.time.length === 0) {
      return null
    }
    const channel = snapshot.channels[harmonicIndex] ?? []
    return analyzeHarmonics(snapshot.time, channel, fundamentalHz)
  }, [fundamentalHz, harmonicIndex, snapshot])

  const handleHarmonicChannelChange = (key: string) => {
    setHarmonicKey(key)
    setFundamentalText(formatFrequencyInput(detectedFrequency(key)))
  }

  const handleAutoFrequency = () => {
    setFundamentalText(formatFrequencyInput(detectedHz))
  }

  const buildCopyText = (): string => {
    const lines = [
      `示波器窗口测量 · 时基 ${formatTime(snapshot.timeWindow)} · 样本 ${snapshot.time.length} 点`,
      formatMeasurementSummary(measurements, snapshot.series),
    ]
    if (harmonic) {
      const label = harmonicSeries?.label ?? `ch${harmonicIndex + 1}`
      const thd =
        harmonic.thdPercent == null ? EMPTY_READOUT : `${harmonic.thdPercent.toFixed(4)} %`
      lines.push(
        '',
        `谐波分析 · 通道 ${label} · 基波 ${formatFrequencyPrecise(
          harmonic.fundamentalHz,
        )} · THD ${thd}`,
        `基波幅值 ${formatSig(harmonic.fundamentalAmplitude, 6)} · 基波有效值 ${formatSig(
          harmonic.fundamentalRms,
          6,
        )}`,
      )
      for (const component of harmonic.components) {
        lines.push(
          `${component.order} 次: ${formatFrequencyPrecise(
            component.frequencyHz,
          )} · 幅值 ${formatSig(component.amplitude, 6)} · 占基波 ${
            component.relativePercent == null
              ? EMPTY_READOUT
              : `${component.relativePercent.toFixed(4)} %`
          }`,
        )
      }
    }
    return lines.join('\n')
  }

  const hasData = snapshot.time.length > 0 && snapshot.series.length > 0

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose()
        }
      }}
    >
      <div
        className="modal modal-measure"
        role="dialog"
        aria-modal="true"
        aria-labelledby="scope-measure-title"
      >
        <header className="modal-header">
          <h2 id="scope-measure-title">示波器测量与分析</h2>
          <button className="icon-btn" type="button" onClick={onClose} aria-label="关闭">
            ✕
          </button>
        </header>

        <div className="modal-body scope-dialog-body">
          {!hasData ? (
            <p className="muted">当前显示窗口暂无数据，请先运行仿真并确保有可见通道。</p>
          ) : (
            <>
              <p className="scope-dialog-meta">
                统计范围：打开弹窗时的显示窗口快照 · 时基 {formatTime(snapshot.timeWindow)} · 样本{' '}
                {snapshot.time.length} 点
              </p>

              <section className="scope-dialog-section">
                <h3>通道测量</h3>
                <div className="scope-dialog-scroll">
                  <table className="scope-measure-table">
                    <thead>
                      <tr>
                        <th scope="col">通道</th>
                        <th scope="col">频率</th>
                        <th scope="col">周期</th>
                        <th scope="col">最大</th>
                        <th scope="col">最小</th>
                        <th scope="col">峰峰值</th>
                        <th scope="col">均值</th>
                        <th scope="col">RMS</th>
                      </tr>
                    </thead>
                    <tbody>
                      {measurements.map((measurement, index) => {
                        const entry = snapshot.series[index]
                        return (
                          <tr key={entry?.key ?? index}>
                            <th scope="row" title={entry?.label}>
                              <i
                                className="channel-dot"
                                style={{ background: entry?.color }}
                                aria-hidden="true"
                              />
                              <span className="scope-measure-channel">
                                {entry?.label ?? `ch${index + 1}`}
                              </span>
                            </th>
                            <td
                              title={
                                measurement.frequencyHz == null
                                  ? '窗口内不足一个完整周期，无法估计频率'
                                  : undefined
                              }
                            >
                              {formatFrequencyPrecise(measurement.frequencyHz)}
                            </td>
                            <td>{formatTimePrecise(measurement.periodSeconds)}</td>
                            <td>{valueCell(measurement, 'max')}</td>
                            <td>{valueCell(measurement, 'min')}</td>
                            <td>{valueCell(measurement, 'peakToPeak')}</td>
                            <td>{valueCell(measurement, 'mean')}</td>
                            <td>{valueCell(measurement, 'rms')}</td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              </section>

              <section className="scope-dialog-section">
                <h3>谐波分析 / THD</h3>
                <div className="scope-harmonic-controls">
                  <label className="scope-control">
                    <span>分析通道</span>
                    <select
                      className="scope-select"
                      aria-label="谐波分析通道"
                      value={harmonicSeries?.key ?? ''}
                      onChange={(event) => handleHarmonicChannelChange(event.target.value)}
                    >
                      {snapshot.series.map((entry) => (
                        <option key={entry.key} value={entry.key}>
                          {entry.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="scope-control">
                    <span>基波频率</span>
                    <input
                      className="scope-select scope-number scope-fundamental-input"
                      type="text"
                      inputMode="decimal"
                      aria-label="基波频率"
                      value={fundamentalText}
                      placeholder="Hz"
                      onChange={(event) => setFundamentalText(event.target.value)}
                    />
                    <span className="scope-number-suffix">Hz</span>
                  </label>
                  <button
                    type="button"
                    className="btn btn-small"
                    disabled={detectedHz == null}
                    onClick={handleAutoFrequency}
                  >
                    自动
                  </button>
                  <span className="scope-harmonic-detected">
                    自动检测：{formatFrequencyPrecise(detectedHz)}
                  </span>
                </div>

                {fundamentalHz == null ? (
                  <p className="muted">
                    请输入大于 0 的基波频率；也可在上方点击「自动」使用时间域测量结果。
                  </p>
                ) : harmonic == null ? (
                  <p className="muted">
                    当前窗口样本不足或基波频率超出 Nyquist 频率，无法完成谐波分析。
                  </p>
                ) : (
                  <>
                    <div className="scope-harmonic-summary" aria-label="谐波分析摘要">
                      <div>
                        <span>基波频率</span>
                        <b>{formatFrequencyPrecise(harmonic.fundamentalHz)}</b>
                      </div>
                      <div>
                        <span>基波幅值</span>
                        <b>{formatSig(harmonic.fundamentalAmplitude, 6)}</b>
                      </div>
                      <div>
                        <span>基波有效值</span>
                        <b>{formatSig(harmonic.fundamentalRms, 6)}</b>
                      </div>
                      <div>
                        <span>THD</span>
                        <b>
                          {harmonic.thdPercent == null
                            ? EMPTY_READOUT
                            : `${harmonic.thdPercent.toFixed(4)} %`}
                        </b>
                      </div>
                    </div>
                    <div className="scope-dialog-scroll scope-harmonic-scroll">
                      <table className="scope-harmonic-table">
                        <thead>
                          <tr>
                            <th scope="col">谐波次数</th>
                            <th scope="col">频率</th>
                            <th scope="col">幅值</th>
                            <th scope="col">占基波</th>
                          </tr>
                        </thead>
                        <tbody>
                          {harmonic.components.map((component) => (
                            <tr
                              key={component.order}
                              className={component.order === 1 ? 'is-fundamental' : ''}
                            >
                              <td>
                                {component.order === 1 ? '基波 (1)' : `${component.order} 次`}
                              </td>
                              <td>{formatFrequencyPrecise(component.frequencyHz)}</td>
                              <td>{formatSig(component.amplitude, 6)}</td>
                              <td>
                                {component.relativePercent == null
                                  ? EMPTY_READOUT
                                  : `${component.relativePercent.toFixed(4)} %`}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <p className="scope-dialog-hint">
                      基于当前显示窗口数据加 Hann 窗做离散傅里叶分析；THD 统计至第{' '}
                      {harmonic.components.length} 次或 Nyquist 频率以内的谐波。高于 Nyquist
                      的分量会混叠，不参与计算。
                    </p>
                  </>
                )}
              </section>
            </>
          )}
        </div>

        <footer className="modal-footer">
          <button
            className="btn"
            type="button"
            disabled={!hasData}
            onClick={() => onCopyText(buildCopyText(), '已复制测量结果')}
          >
            复制结果
          </button>
          <button className="btn btn-primary" type="button" onClick={onClose}>
            关闭
          </button>
        </footer>
      </div>
    </div>
  )
}
