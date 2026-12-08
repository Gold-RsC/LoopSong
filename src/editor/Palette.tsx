import type { CSSProperties } from 'react'
import { paletteCategories } from './paletteData'

const totalItems = paletteCategories.reduce((sum, category) => sum + category.items.length, 0)

export default function Palette() {
  return (
    <aside className="panel palette" aria-label="元件库">
      <header className="panel-header">
        <h2>元件库</h2>
        <span className="panel-count">{totalItems}</span>
      </header>

      <label className="palette-search">
        <span className="sr-only">搜索元件</span>
        <input type="search" placeholder="搜索元件（M1）" disabled />
      </label>

      <div className="palette-body">
        {paletteCategories.map((category) => (
          <section
            className="palette-category"
            key={category.id}
            style={{ '--cat-color': category.color } as CSSProperties}
          >
            <header className="palette-category-header">
              <span className="cat-dot" aria-hidden="true" />
              <h3>{category.label}</h3>
              <span className="cat-count">{category.items.length}</span>
            </header>
            <ul className="palette-items">
              {category.items.map((item) => (
                <li key={item.id}>
                  <button
                    className="palette-item"
                    type="button"
                    disabled
                    title={`${item.label}：拖拽将在 M1 实现`}
                  >
                    <span className="item-grip" aria-hidden="true" />
                    {item.label}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>

      <p className="palette-hint">静态元件库（M0）· 拖拽与连线在 M1 实现</p>
    </aside>
  )
}
