import { useEffect, useRef, useState } from 'react'

export interface ToolbarMenuItem {
  key: string
  label: string
  shortcut?: string
  disabled?: boolean
  separatorBefore?: boolean
  heading?: boolean
  children?: ToolbarMenuItem[]
  onSelect?: () => void
}

interface ToolbarMenuProps {
  label: string
  items: ToolbarMenuItem[]
}

export default function ToolbarMenu({ label, items }: ToolbarMenuProps) {
  const [open, setOpen] = useState(false)
  const [expandedKeys, setExpandedKeys] = useState<Set<string>>(() => new Set())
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

  const toggleExpanded = (key: string) => {
    setExpandedKeys((current) => {
      const next = new Set(current)
      if (next.has(key)) {
        next.delete(key)
      } else {
        next.add(key)
      }
      return next
    })
  }

  const closeMenu = () => {
    setOpen(false)
    setExpandedKeys(new Set())
  }

  const renderItem = (item: ToolbarMenuItem, depth = 0) => {
    if (item.heading) {
      return (
        <div key={item.key}>
          {item.separatorBefore && <div className="toolbar-menu-sep" role="separator" />}
          <div className="toolbar-menu-heading" role="presentation">
            {item.label}
          </div>
        </div>
      )
    }
    if (item.children && item.children.length > 0) {
      const expanded = expandedKeys.has(item.key)
      return (
        <div key={item.key}>
          {item.separatorBefore && <div className="toolbar-menu-sep" role="separator" />}
          <button
            className={`toolbar-menu-item toolbar-menu-group-toggle${depth > 0 ? ' is-child' : ''}`}
            type="button"
            role="menuitem"
            aria-expanded={expanded}
            disabled={item.disabled}
            onClick={() => toggleExpanded(item.key)}
          >
            <span>{item.label}</span>
            <span className="toolbar-menu-caret" aria-hidden="true">
              {expanded ? '▾' : '▸'}
            </span>
          </button>
          {expanded && (
            <div className="toolbar-menu-children" role="group" aria-label={item.label}>
              {item.children.map((child) => renderItem(child, depth + 1))}
            </div>
          )}
        </div>
      )
    }
    return (
      <div key={item.key}>
        {item.separatorBefore && <div className="toolbar-menu-sep" role="separator" />}
        <button
          className={`toolbar-menu-item${depth > 0 ? ' is-child' : ''}`}
          type="button"
          role="menuitem"
          data-menu-key={item.key}
          disabled={item.disabled}
          title={depth > 0 ? item.label : undefined}
          onClick={() => {
            closeMenu()
            item.onSelect?.()
          }}
        >
          <span>{item.label}</span>
          {item.shortcut && <kbd>{item.shortcut}</kbd>}
        </button>
      </div>
    )
  }

  return (
    <div className="toolbar-menu-wrap" ref={wrapperRef}>
      <button
        ref={triggerRef}
        className="btn toolbar-menu-trigger"
        type="button"
        data-toolbar-menu={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => {
          if (open) {
            closeMenu()
          } else {
            setExpandedKeys(new Set())
            setOpen(true)
          }
        }}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' && !open) {
            event.preventDefault()
            setExpandedKeys(new Set())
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
          {items.map((item) => renderItem(item))}
        </div>
      )}
    </div>
  )
}
