import { paramNumber } from '../params'
import { blockShell, type BlockContext, type RuntimeBlock, type StepArgs } from '../runtime'

export function createIntegratorBlock(ctx: BlockContext): RuntimeBlock {
  const block = blockShell(ctx)
  let value = 0

  const blockImpl: RuntimeBlock = {
    ...block,
    continuous: true,
    reset: () => {
      value = paramNumber(blockImpl.params, 'initial', 0)
      blockImpl.outputValues[0] = value
      blockImpl.initialOutputs[0] = value
    },
    step: ({ dt, inputs }: StepArgs) => {
      value += inputs[0] * dt
      blockImpl.outputValues[0] = value
    },
  }

  return blockImpl
}

export function createFirstOrderBlock(ctx: BlockContext): RuntimeBlock {
  const block = blockShell(ctx)
  let value = 0

  const blockImpl: RuntimeBlock = {
    ...block,
    continuous: true,
    reset: () => {
      value = 0
      blockImpl.outputValues[0] = 0
      blockImpl.initialOutputs[0] = 0
    },
    step: ({ dt, inputs }: StepArgs) => {
      const gain = paramNumber(blockImpl.params, 'k', 1)
      const tau = Math.max(1e-9, paramNumber(blockImpl.params, 'tau', 0.01))
      value += ((gain * inputs[0] - value) * dt) / tau
      blockImpl.outputValues[0] = value
    },
  }

  return blockImpl
}

export function createLcBlock(ctx: BlockContext): RuntimeBlock {
  const block = blockShell(ctx)
  let current = 0
  let voltage = 0

  const blockImpl: RuntimeBlock = {
    ...block,
    continuous: true,
    reset: () => {
      current = 0
      voltage = 0
      blockImpl.outputValues[0] = 0
      blockImpl.outputValues[1] = 0
      blockImpl.initialOutputs[0] = 0
      blockImpl.initialOutputs[1] = 0
    },
    step: ({ dt, inputs }: StepArgs) => {
      const inductance = Math.max(1e-9, paramNumber(blockImpl.params, 'l', 0.002))
      const capacitance = Math.max(1e-12, paramNumber(blockImpl.params, 'c', 1e-5))
      const resistance = Math.max(1e-6, paramNumber(blockImpl.params, 'r', 12))
      const inputVoltage = inputs[0]

      // 半隐式 Euler：先更新电感电流，再用新电流更新电容电压，高 Q 下保持稳定
      current += ((inputVoltage - voltage) / inductance) * dt
      voltage += ((current - voltage / resistance) / capacitance) * dt

      blockImpl.outputValues[0] = voltage
      blockImpl.outputValues[1] = current
    },
  }

  return blockImpl
}

interface StateSpaceModel {
  a: number[][]
  b: number[]
  c: number[]
  d: number
  n: number
}

function parseStateSpace(params: Record<string, unknown>): StateSpaceModel {
  const rawA = params.a
  if (
    !Array.isArray(rawA) ||
    rawA.length === 0 ||
    !rawA.every(
      (row) =>
        Array.isArray(row) &&
        row.length === rawA.length &&
        row.every((value) => typeof value === 'number' && Number.isFinite(value)),
    )
  ) {
    throw new Error('状态空间矩阵 A 必须是有限数值的 n×n 方阵')
  }
  const n = rawA.length
  const toVector = (value: unknown, label: string): number[] => {
    if (
      !Array.isArray(value) ||
      value.length !== n ||
      !value.every((item) => typeof item === 'number' && Number.isFinite(item))
    ) {
      throw new Error(`状态空间向量 ${label} 必须是长度为 ${n} 的有限数值数组`)
    }
    return value as number[]
  }
  const d = params.d
  if (typeof d !== 'number' || !Number.isFinite(d)) {
    throw new Error('状态空间直通项 D 必须是有限数值')
  }

  return {
    a: rawA as number[][],
    b: toVector(params.b, 'B'),
    c: toVector(params.c, 'C'),
    d,
    n,
  }
}

export function createStateSpaceBlock(ctx: BlockContext): RuntimeBlock {
  const block = blockShell(ctx)
  let model = parseStateSpace(ctx.params)
  let state = new Float64Array(model.n)
  let derivative = new Float64Array(model.n)

  const blockImpl: RuntimeBlock = {
    ...block,
    continuous: true,
    reset: () => {
      state.fill(0)
      blockImpl.outputValues[0] = 0
      blockImpl.initialOutputs[0] = 0
    },
    step: ({ dt, inputs }: StepArgs) => {
      const input = inputs[0]
      for (let row = 0; row < model.n; row += 1) {
        let sum = model.b[row] * input
        for (let column = 0; column < model.n; column += 1) {
          sum += model.a[row][column] * state[column]
        }
        derivative[row] = sum
      }

      let output = model.d * input
      for (let index = 0; index < model.n; index += 1) {
        output += model.c[index] * state[index]
        state[index] += derivative[index] * dt
      }
      blockImpl.outputValues[0] = output
    },
    onParamsChanged: () => {
      const next = parseStateSpace(blockImpl.params)
      if (next.n !== state.length) {
        state = new Float64Array(next.n)
        derivative = new Float64Array(next.n)
      }
      model = next
    },
  }

  return blockImpl
}

export function createSecondOrderBlock(ctx: BlockContext): RuntimeBlock {
  const block = blockShell(ctx)
  let position = 0
  let velocity = 0

  const blockImpl: RuntimeBlock = {
    ...block,
    continuous: true,
    reset: () => {
      position = 0
      velocity = 0
      blockImpl.outputValues[0] = 0
      blockImpl.outputValues[1] = 0
      blockImpl.initialOutputs[0] = 0
      blockImpl.initialOutputs[1] = 0
    },
    step: ({ dt, inputs }: StepArgs) => {
      const wn = Math.max(1e-6, paramNumber(blockImpl.params, 'wn', 62.83))
      const zeta = Math.max(0, paramNumber(blockImpl.params, 'zeta', 0.707))
      const gain = paramNumber(blockImpl.params, 'k', 1)
      const acceleration =
        gain * wn * wn * inputs[0] - 2 * zeta * wn * velocity - wn * wn * position
      velocity += acceleration * dt
      position += velocity * dt
      blockImpl.outputValues[0] = position
      blockImpl.outputValues[1] = velocity
    },
  }

  return blockImpl
}

export function createDcMotorBlock(ctx: BlockContext): RuntimeBlock {
  const block = blockShell(ctx)
  let speed = 0
  let current = 0

  const blockImpl: RuntimeBlock = {
    ...block,
    continuous: true,
    reset: () => {
      speed = 0
      current = 0
      blockImpl.outputValues[0] = 0
      blockImpl.outputValues[1] = 0
      blockImpl.initialOutputs[0] = 0
      blockImpl.initialOutputs[1] = 0
    },
    step: ({ dt, inputs }: StepArgs) => {
      const resistance = Math.max(1e-6, paramNumber(blockImpl.params, 'r', 1))
      const inductance = Math.max(1e-9, paramNumber(blockImpl.params, 'l', 0.001))
      const ke = paramNumber(blockImpl.params, 'ke', 0.01)
      const kt = paramNumber(blockImpl.params, 'kt', 0.01)
      const inertia = Math.max(1e-9, paramNumber(blockImpl.params, 'j', 0.0001))
      const damping = Math.max(0, paramNumber(blockImpl.params, 'b', 0.00001))

      // 半隐式 Euler：先更新电流，再用新电流更新转速
      current += ((inputs[0] - resistance * current - ke * speed) / inductance) * dt
      speed += ((kt * current - damping * speed) / inertia) * dt
      blockImpl.outputValues[0] = speed
      blockImpl.outputValues[1] = current
    },
  }

  return blockImpl
}

export function createSaturationBlock(ctx: BlockContext): RuntimeBlock {
  const block = blockShell(ctx)

  const blockImpl: RuntimeBlock = {
    ...block,
    reset: () => {
      blockImpl.outputValues[0] = 0
      blockImpl.initialOutputs[0] = 0
    },
    step: ({ inputs }: StepArgs) => {
      const minimum = paramNumber(blockImpl.params, 'min', -1)
      const maximum = paramNumber(blockImpl.params, 'max', 1)
      blockImpl.outputValues[0] = Math.min(maximum, Math.max(minimum, inputs[0]))
    },
  }

  return blockImpl
}

export function createUnitDelayBlock(ctx: BlockContext): RuntimeBlock {
  const block = blockShell(ctx)
  let previous = 0

  const blockImpl: RuntimeBlock = {
    ...block,
    reset: () => {
      previous = 0
      blockImpl.outputValues[0] = 0
      blockImpl.initialOutputs[0] = 0
    },
    step: ({ inputs }: StepArgs) => {
      blockImpl.outputValues[0] = previous
      previous = inputs[0]
    },
  }

  return blockImpl
}
