import { useEffect, useRef, useState } from 'react'

export interface ToolbarMenuItem {
  key: string
  label: string
  shortcut?: string
  disabled?: boolean
  separatorBefore?: boolean
  heading?: boolean
  onSelect?: () => void
}

interface ToolbarMenuProps {
  label: string
  items: ToolbarMenuItem[]
}

export default function ToolbarMenu({ label, items }: ToolbarMenuProps) {
  const [open, setOpen] = useState(false)
  const wrapperRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) {
      return
    }
    const handlePointerDown = (event: MouseEvent) => {
      if (!wrapperRef.current?.contains(event.target as Node)) {
        setOpen(false)
      }
    }
    const focusFirstItem = () => {
      const first = menuRef.current?.querySelector<HTMLButtonElement>(
        '.toolbar-menu-item:not(:disabled)',
      )
      first?.focus()
    }
    const frame = window.requestAnimationFrame(focusFirstItem)
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false)
        triggerRef.current?.focus()
      }
    }
    document.addEventListener('mousedown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      window.cancelAnimationFrame(frame)
      document.removeEventListener('mousedown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [open])

  const handleMenuKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
      return
    }
    const items = Array.from(
      menuRef.current?.querySelectorAll<HTMLButtonElement>('.toolbar-menu-item:not(:disabled)') ??
        [],
    )
    if (items.length === 0) {
      return
    }
    event.preventDefault()
    const currentIndex = items.indexOf(document.activeElement as HTMLButtonElement)
    let nextIndex = currentIndex
    if (event.key === 'ArrowDown') {
      nextIndex = (currentIndex + 1) % items.length
    } else if (event.key === 'ArrowUp') {
      nextIndex = (currentIndex - 1 + items.length) % items.length
    } else if (event.key === 'Home') {
      nextIndex = 0
    } else if (event.key === 'End') {
      nextIndex = items.length - 1
    }
    items[nextIndex]?.focus()
  }

  return (
    <div className="toolbar-menu-wrap" ref={wrapperRef}>
      <button
        ref={triggerRef}
        className="btn toolbar-menu-trigger"
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' && !open) {
            event.preventDefault()
            setOpen(true)
          }
        }}
      >
        {label}
      </button>
      {open && (
        <div
          ref={menuRef}
          className="toolbar-menu"
          role="menu"
          aria-label={`${label}菜单`}
          onKeyDown={handleMenuKeyDown}
        >
          {items.map((item) => (
            <div key={item.key}>
              {item.separatorBefore && <div className="toolbar-menu-sep" role="separator" />}
              {item.heading ? (
                <div className="toolbar-menu-heading" role="presentation">
                  {item.label}
                </div>
              ) : (
                <button
                  className="toolbar-menu-item"
                  type="button"
                  role="menuitem"
                  disabled={item.disabled}
                  onClick={() => {
                    setOpen(false)
                    item.onSelect?.()
                  }}
                >
                  <span>{item.label}</span>
                  {item.shortcut && <kbd>{item.shortcut}</kbd>}
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
