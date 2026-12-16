import { paramBoolean } from '../params'
import { blockShell, type BlockContext, type RuntimeBlock } from '../runtime'
import type { ProbeReading } from '../types'

/**
 * 数显笔（测试笔 / 探针）：
 * - 高阻并联取样，只读输入，不向电路输出；
 * - 读数 = 探针 u − 参考 / 地 ref（ref 未连接时为 0）；
 * - 记录读数与最大 / 最小值；hold=true 时冻结当前读数。
 */
export function createProbeBlock(ctx: BlockContext): RuntimeBlock {
  const block = blockShell(ctx)
  let latest = 0
  let minimum = 0
  let maximum = 0
  let hasReading = false

  const blockImpl: RuntimeBlock = {
    ...block,
    reset: () => {
      latest = 0
      minimum = 0
      maximum = 0
      hasReading = false
    },
    step: ({ inputs, connected }) => {
      if (!connected[0]) {
        return
      }
      if (hasReading && paramBoolean(blockImpl.params, 'hold', false)) {
        return
      }
      const tip = inputs[0] ?? 0
      const reference = connected[1] ? (inputs[1] ?? 0) : 0
      const value = tip - reference
      latest = value
      if (!hasReading) {
        minimum = value
        maximum = value
        hasReading = true
        return
      }
      if (value < minimum) {
        minimum = value
      }
      if (value > maximum) {
        maximum = value
      }
    },
    getProbeReading: (): ProbeReading | null =>
      hasReading ? { value: latest, min: minimum, max: maximum } : null,
  }

  return blockImpl
}
