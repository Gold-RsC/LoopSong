import { describe, expect, it } from 'vitest'
import { paletteCategories } from '../../src/editor/paletteData'

describe('元件库静态清单', () => {
  it('包含信号源、数学/对象、控制器、示波器四个分类', () => {
    expect(paletteCategories.map((category) => category.id)).toEqual([
      'source',
      'math',
      'controller',
      'scope',
    ])
  })

  it('每个分类至少有一个元件', () => {
    for (const category of paletteCategories) {
      expect(category.items.length).toBeGreaterThan(0)
    }
  })

  it('所有元件 id 唯一', () => {
    const ids = paletteCategories.flatMap((category) => category.items.map((item) => item.id))
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('分类颜色互不重复', () => {
    const colors = paletteCategories.map((category) => category.color)
    expect(new Set(colors).size).toBe(colors.length)
  })
})
