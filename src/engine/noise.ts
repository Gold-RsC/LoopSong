import seedrandom from 'seedrandom'

export interface GaussianSource {
  next: () => number
}

/**
 * 确定性高斯噪声源：同一 seed 在相同调用次数下产生相同序列。
 * 使用 Box-Muller，不使用 Math.random()。
 */
export function createGaussian(seed: string): GaussianSource {
  const prng = seedrandom.alea(seed)
  let spare: number | null = null

  const next = (): number => {
    if (spare !== null) {
      const value = spare
      spare = null
      return value
    }

    let u = 0
    while (u === 0) {
      u = prng()
    }
    const v = prng()
    const magnitude = Math.sqrt(-2 * Math.log(u))
    spare = magnitude * Math.sin(2 * Math.PI * v)
    return magnitude * Math.cos(2 * Math.PI * v)
  }

  return { next }
}
