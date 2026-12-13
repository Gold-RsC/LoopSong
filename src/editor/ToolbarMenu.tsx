import { useEffect, useRef, useState } from 'react'

export interface ToolbarMenuItem {
  key: string
  label: string
  shortcut?: string
  disabled?: boolean
  separatorBefore?: boolean
  onSelect: () => void
}

interface ToolbarMenuProps {
  label: string
  items: ToolbarMenuItem[]
}

export default function ToolbarMenu({ label, items }: ToolbarMenuProps) {
  const [open, setOpen] = useState(false)
  const wrapperRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) {
      return
    }
    const handlePointerDown = (event: MouseEvent) => {
      if (!wrapperRef.current?.contains(event.target as Node)) {
        setOpen(false)
      }
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [open])

  return (
    <div className="toolbar-menu-wrap" ref={wrapperRef}>
      <button
        className="btn toolbar-menu-trigger"
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        {label}
        <span className="toolbar-menu-caret" aria-hidden="true">
          ▾
        </span>
      </button>
      {open && (
        <div className="toolbar-menu" role="menu" aria-label={`${label}菜单`}>
          {items.map((item) => (
            <div key={item.key}>
              {item.separatorBefore && <div className="toolbar-menu-sep" role="separator" />}
              <button
                className="toolbar-menu-item"
                type="button"
                role="menuitem"
                disabled={item.disabled}
                onClick={() => {
                  setOpen(false)
                  item.onSelect()
                }}
              >
                <span>{item.label}</span>
                {item.shortcut && <kbd>{item.shortcut}</kbd>}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
