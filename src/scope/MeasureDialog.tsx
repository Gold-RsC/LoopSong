import { useEffect, useMemo, useState } from 'react'
import { useDialogFocus } from '../lib/useDialogFocus'
import { analyzeHarmonics, measureChannels, type ChannelMeasurement } from './scopeAnalysis'
import HarmonicSpectrumChart from './HarmonicSpectrumChart'
import type { ReadoutSeries } from './scopeExport'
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
}

const MAX_HARMONIC_ORDER = 10

function valueCell(measurement: ChannelMeasurement, key: keyof ChannelMeasurement): string {
  return formatSig(measurement[key], 6)
}

function thdCell(thdPercent: number | null): string {
  return thdPercent == null ? EMPTY_READOUT : `${thdPercent.toFixed(4)} %`
}

export default function MeasureDialog({ snapshot, onClose }: MeasureDialogProps) {
  const dialogRef = useDialogFocus<HTMLDivElement>()
  const measurements = useMemo(() => measureChannels(snapshot.time, snapshot.channels), [snapshot])

  const [spectrumMode, setSpectrumMode] = useState<'magnitude' | 'phase'>('magnitude')

  const harmonics = useMemo(
    () =>
      snapshot.channels.map((channel, index) => {
        const fundamental = measurements[index]?.frequencyHz ?? null
        if (fundamental == null || snapshot.time.length === 0) {
          return null
        }
        return analyzeHarmonics(snapshot.time, channel, fundamental, MAX_HARMONIC_ORDER)
      }),
    [measurements, snapshot],
  )

  const harmonicOrders = useMemo(() => {
    let maxOrder = 0
    for (const harmonic of harmonics) {
      if (harmonic) {
        maxOrder = Math.max(maxOrder, harmonic.components.length)
      }
    }
    const orders: number[] = []
    for (let order = 1; order <= maxOrder; order += 1) {
      orders.push(order)
    }
    return orders
  }, [harmonics])

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [onClose])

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
        ref={dialogRef}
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

              <section className="scope-dialog-section" aria-label="通道对比">
                <h3>通道对比</h3>
                <div className="scope-dialog-scroll">
                  <table className="scope-measure-table">
                    <thead>
                      <tr>
                        <th scope="col">通道</th>
                        <th scope="col">频率</th>
                        <th scope="col">周期</th>
                        <th scope="col">THD</th>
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
                            <td>{thdCell(harmonics[index]?.thdPercent ?? null)}</td>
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

              <section className="scope-dialog-section" aria-label="谐波对比">
                <div className="scope-dialog-section-head">
                  <h3>FFT 频谱图 / 相位谱</h3>
                  <div className="scope-spectrum-toggle" role="group" aria-label="频谱显示模式">
                    <button
                      type="button"
                      className={spectrumMode === 'magnitude' ? 'is-active' : ''}
                      aria-pressed={spectrumMode === 'magnitude'}
                      onClick={() => setSpectrumMode('magnitude')}
                    >
                      幅值谱
                    </button>
                    <button
                      type="button"
                      className={spectrumMode === 'phase' ? 'is-active' : ''}
                      aria-pressed={spectrumMode === 'phase'}
                      onClick={() => setSpectrumMode('phase')}
                    >
                      相位谱
                    </button>
                  </div>
                </div>
                {harmonicOrders.length === 0 ? (
                  <p className="muted">
                    当前窗口无法自动估计基波频率（不足一个完整周期或直流信号），无法进行谐波对比。
                  </p>
                ) : (
                  <>
                    <HarmonicSpectrumChart
                      series={snapshot.series}
                      harmonics={harmonics}
                      mode={spectrumMode}
                    />
                    <div className="scope-dialog-scroll scope-harmonic-scroll">
                      <table className="scope-harmonic-table">
                        <thead>
                          <tr>
                            <th scope="col">谐波次数</th>
                            {snapshot.series.map((entry, index) => (
                              <th scope="col" key={entry.key} title={entry.label}>
                                <i
                                  className="channel-dot"
                                  style={{ background: entry.color }}
                                  aria-hidden="true"
                                />
                                <span className="scope-harmonic-channel">
                                  {entry.label || `ch${index + 1}`}
                                </span>
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {harmonicOrders.map((order) => (
                            <tr key={order}>
                              <td>{order === 1 ? '1 次 (基波)' : `${order} 次`}</td>
                              {snapshot.series.map((entry, index) => {
                                const component = harmonics[index]?.components.find(
                                  (item) => item.order === order,
                                )
                                return (
                                  <td
                                    key={entry.key}
                                    title={
                                      component
                                        ? `幅值 ${formatSig(component.amplitude, 8)} · 相位 ${component.phaseDeg.toFixed(2)}° · 频率 ${formatFrequencyPrecise(component.frequencyHz)}`
                                        : undefined
                                    }
                                  >
                                    {component ? (
                                      <span className="scope-harmonic-value">
                                        <span>{formatSig(component.amplitude, 5)}</span>
                                        <span className="scope-harmonic-percent">
                                          {component.relativePercent == null
                                            ? EMPTY_READOUT
                                            : `${component.relativePercent.toFixed(3)}%`}
                                        </span>
                                      </span>
                                    ) : (
                                      EMPTY_READOUT
                                    )}
                                  </td>
                                )
                              })}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}
                <p className="scope-dialog-hint">
                  基波频率由各通道时间域测量自动确定并显示在图例中；频谱图与相位谱按 1–
                  {MAX_HARMONIC_ORDER} 次谐波绘制，相位以显示窗口起点为参考。谐波表每格显示「幅值 /
                  占基波比例」；THD 统计至第 {MAX_HARMONIC_ORDER} 次或 Nyquist 频率以内的谐波（Hann
                  窗离散傅里叶分析，高于 Nyquist 的分量会混叠，不参与计算）。
                </p>
              </section>
            </>
          )}
        </div>

        <footer className="modal-footer">
          <button className="btn btn-primary" type="button" onClick={onClose}>
            关闭
          </button>
        </footer>
      </div>
    </div>
  )
}
