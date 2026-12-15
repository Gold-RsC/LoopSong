import { useEffect, useRef } from 'react'

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ')

function isVisible(element: HTMLElement): boolean {
  if (element.hasAttribute('inert') || element.getAttribute('aria-hidden') === 'true') {
    return false
  }
  return element.getClientRects().length > 0
}

/**
 * 弹窗焦点管理：
 * - 打开时聚焦 data-autofocus 元素或第一个可聚焦控件；
 * - Tab / Shift+Tab 在弹窗内循环，不逃逸到底层界面；
 * - 关闭时把焦点还给打开前的元素。
 */
export function useDialogFocus<T extends HTMLElement>(active = true) {
  const ref = useRef<T>(null)

  useEffect(() => {
    if (!active) {
      return
    }
    const dialog = ref.current
    if (!dialog) {
      return
    }
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null

    const getFocusable = () =>
      Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(isVisible)

    const initial =
      dialog.querySelector<HTMLElement>('[data-autofocus]') ?? getFocusable()[0] ?? dialog
    if (initial === dialog && !dialog.hasAttribute('tabindex')) {
      dialog.setAttribute('tabindex', '-1')
    }
    initial.focus({ preventScroll: true })

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Tab') {
        return
      }
      const focusable = getFocusable()
      if (focusable.length === 0) {
        event.preventDefault()
        dialog.focus()
        return
      }
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      const current = document.activeElement
      if (event.shiftKey) {
        if (!(current instanceof Node) || current === first || !dialog.contains(current)) {
          event.preventDefault()
          last.focus()
        }
      } else if (!(current instanceof Node) || current === last || !dialog.contains(current)) {
        event.preventDefault()
        first.focus()
      }
    }

    dialog.addEventListener('keydown', handleKeyDown)
    return () => {
      dialog.removeEventListener('keydown', handleKeyDown)
      if (previous && document.contains(previous)) {
        previous.focus({ preventScroll: true })
      }
    }
  }, [active])

  return ref
}
