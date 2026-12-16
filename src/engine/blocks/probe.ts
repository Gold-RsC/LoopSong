import { blockShell, type BlockContext, type RuntimeBlock } from '../runtime'
import type { ProbeReading } from '../types'

/**
 * 数显笔（测试笔 / 探针）：
 * - 高阻并联取样，只读输入，不向电路输出；
 * - 记录当前读数、最小值、最大值、平均值与 RMS；
 * - resetProbeReading 清空读数与全部累计统计，重新开始测量。
 */
export function createProbeBlock(ctx: BlockContext): RuntimeBlock {
  const block = blockShell(ctx)
  let latest = 0
  let minimum = 0
  let maximum = 0
  let sum = 0
  let sumSquares = 0
  let samples = 0
  let hasReading = false

  const resetReading = (): void => {
    latest = 0
    minimum = 0
    maximum = 0
    sum = 0
    sumSquares = 0
    samples = 0
    hasReading = false
  }

  const blockImpl: RuntimeBlock = {
    ...block,
    reset: resetReading,
    resetProbeReading: resetReading,
    step: ({ inputs, connected }) => {
      if (!connected[0]) {
        return
      }
      const value = inputs[0] ?? 0
      latest = value
      if (!hasReading) {
        minimum = value
        maximum = value
        hasReading = true
      } else {
        if (value < minimum) {
          minimum = value
        }
        if (value > maximum) {
          maximum = value
        }
      }
      sum += value
      sumSquares += value * value
      samples += 1
    },
    getProbeReading: (): ProbeReading | null =>
      hasReading
        ? {
            value: latest,
            min: minimum,
            max: maximum,
            average: sum / samples,
            rms: Math.sqrt(sumSquares / samples),
          }
        : null,
  }

  return blockImpl
}
