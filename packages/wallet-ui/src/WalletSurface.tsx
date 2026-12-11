'use client'

import {
  type CSSProperties,
  type ReactNode,
  type RefObject,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState
} from 'react'
import { createPortal } from 'react-dom'

export type TWalletSurfaceProps = {
  children: ReactNode
  desktopRight?: string
  desktopTop?: string
  desktopWidth?: string
  dialogId: string
  fillVisibleViewport?: boolean
  hideHeader?: boolean
  isOpen: boolean
  onBack?: () => void
  onClose: () => void
  placement?: 'responsive' | 'centered'
  restoreFocus?: boolean | RefObject<boolean>
  suspended?: boolean
  themeClassName?: string
  title: string
  toolbar?: ReactNode
  triggerSelector?: string
}

const MOBILE_QUERY = '(max-width: 639px)'
const FOCUSABLE_SELECTOR =
  'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

function isVisible(element: HTMLElement): boolean {
  return !element.closest('[inert], [hidden]') && element.checkVisibility?.({ checkVisibilityCSS: true }) !== false
}

function OpenWalletSurface({
  children,
  desktopRight = '1rem',
  desktopTop = '6rem',
  desktopWidth = '23rem',
  dialogId,
  fillVisibleViewport = false,
  hideHeader = false,
  onBack,
  onClose,
  placement = 'responsive',
  restoreFocus = true,
  suspended = false,
  themeClassName = '',
  title,
  toolbar,
  triggerSelector = '[data-wallet-drawer-trigger], [data-wallet-account-trigger], [data-mobile-nav-trigger]'
}: Omit<TWalletSurfaceProps, 'isOpen'>) {
  const rootRef = useRef<HTMLDivElement>(null)
  const dialogRef = useRef<HTMLElement>(null)
  const closeRef = useRef(onClose)
  const restoreFocusRef = useRef(restoreFocus)
  const previousFocusRef = useRef(
    document.activeElement instanceof HTMLElement && document.activeElement !== document.body
      ? document.activeElement
      : Array.from(document.querySelectorAll<HTMLElement>(triggerSelector)).find(isVisible)
  )
  const titleId = useId()
  const [mobileViewport, setMobileViewport] = useState(() => window.matchMedia(MOBILE_QUERY).matches)
  const isCentered = placement === 'centered' && !fillVisibleViewport
  const isModal = isCentered || mobileViewport || fillVisibleViewport
  closeRef.current = onClose
  restoreFocusRef.current = restoreFocus

  // Viewport changes and focus/scroll ownership are browser lifecycles, outside React state.
  useEffect(() => {
    const query = window.matchMedia(MOBILE_QUERY)
    const update = () => setMobileViewport(query.matches)
    query.addEventListener('change', update)
    return () => query.removeEventListener('change', update)
  }, [])

  // The keyboard can shrink or pan the visual viewport independently of the CSS layout viewport.
  useLayoutEffect(() => {
    const dialog = dialogRef.current
    if (!fillVisibleViewport || !dialog) return
    const viewport = window.visualViewport
    const update = () => {
      dialog.style.setProperty('--wallet-ui-viewport-top', `${Math.max(0, viewport?.offsetTop ?? 0)}px`)
      dialog.style.setProperty('--wallet-ui-viewport-height', `${viewport?.height ?? window.innerHeight}px`)
    }
    update()
    viewport?.addEventListener('resize', update)
    viewport?.addEventListener('scroll', update)
    window.addEventListener('resize', update)
    return () => {
      viewport?.removeEventListener('resize', update)
      viewport?.removeEventListener('scroll', update)
      window.removeEventListener('resize', update)
      dialog.style.removeProperty('--wallet-ui-viewport-top')
      dialog.style.removeProperty('--wallet-ui-viewport-height')
    }
  }, [fillVisibleViewport])

  // Install dismissal and focus behavior only while this surface owns the browser focus.
  useEffect(() => {
    if (suspended) return
    const previousOverflow = document.body.style.overflow
    const previousOverscroll = document.body.style.overscrollBehavior
    const siblings = isModal
      ? Array.from(document.body.children)
          .filter((element): element is HTMLElement => element instanceof HTMLElement && element !== rootRef.current)
          .map((element) => ({ element, inert: element.inert }))
      : []
    siblings.forEach(({ element }) => {
      element.inert = true
    })
    if (isModal) {
      document.body.style.overflow = 'hidden'
      document.body.style.overscrollBehavior = 'none'
    }
    const focusFrame = requestAnimationFrame(() => dialogRef.current?.focus())
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target
      if (!(target instanceof Element) || dialogRef.current?.contains(target) || target.closest(triggerSelector)) {
        return
      }
      if (isModal) event.preventDefault()
      // Let a clicked page control receive focus when dismissing a popover.
      restoreFocusRef.current = isModal
      closeRef.current()
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        closeRef.current()
        return
      }
      if (event.key !== 'Tab' || !dialogRef.current) {
        return
      }
      const focusable = Array.from(dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
        (element) => element.tabIndex >= 0 && isVisible(element) && element.getAttribute('aria-hidden') !== 'true'
      )
      const first = focusable[0]
      const last = focusable.at(-1)
      const onDialog = document.activeElement === dialogRef.current
      const movesOutside =
        (event.shiftKey && (document.activeElement === first || onDialog)) ||
        (!event.shiftKey && document.activeElement === last)

      if (!isModal) {
        if (movesOutside) {
          event.preventDefault()
          const outsideControls = Array.from(document.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
            (element) => !rootRef.current?.contains(element) && isVisible(element)
          )
          const triggerIndex = previousFocusRef.current ? outsideControls.indexOf(previousFocusRef.current) : -1
          const nextFocus = event.shiftKey ? previousFocusRef.current : outsideControls[triggerIndex + 1]
          restoreFocusRef.current = false
          closeRef.current()
          ;(nextFocus ?? previousFocusRef.current)?.focus()
        }
        return
      }
      if (!first || !last) {
        event.preventDefault()
        dialogRef.current.focus()
      } else if (movesOutside || !dialogRef.current.contains(document.activeElement)) {
        event.preventDefault()
        ;(event.shiftKey ? last : first).focus()
      }
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      cancelAnimationFrame(focusFrame)
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
      siblings.forEach(({ element, inert }) => {
        element.inert = inert
      })
      document.body.style.overflow = previousOverflow
      document.body.style.overscrollBehavior = previousOverscroll
      if (typeof restoreFocusRef.current === 'boolean' ? restoreFocusRef.current : restoreFocusRef.current.current) {
        const trigger =
          previousFocusRef.current?.isConnected && isVisible(previousFocusRef.current)
            ? previousFocusRef.current
            : Array.from(document.querySelectorAll<HTMLElement>(triggerSelector)).find(isVisible)
        trigger?.focus()
      }
    }
  }, [isModal, suspended, triggerSelector])

  return createPortal(
    <div ref={rootRef} className={themeClassName} hidden={suspended}>
      {isModal && <div aria-hidden className="wallet-ui-backdrop fixed inset-0 z-[9999] bg-modal-overlay" />}
      <section
        id={dialogId}
        ref={dialogRef}
        data-wallet-drawer
        data-centered={isCentered || undefined}
        role="dialog"
        tabIndex={-1}
        aria-modal={isModal || undefined}
        aria-labelledby={titleId}
        style={
          {
            '--wallet-ui-desktop-right': desktopRight,
            '--wallet-ui-desktop-top': desktopTop,
            '--wallet-ui-desktop-width': desktopWidth
          } as CSSProperties
        }
        className={`wallet-ui-panel fixed z-[10000] flex flex-col overflow-hidden bg-surface text-text-primary shadow-lg focus:outline-none ${
          fillVisibleViewport
            ? 'inset-x-0 top-[var(--wallet-ui-viewport-top,0px)] h-[var(--wallet-ui-viewport-height,100dvh)] pt-[env(safe-area-inset-top)]'
            : isCentered
              ? 'inset-0 m-auto h-fit max-h-[calc(100dvh-2rem)] w-[var(--wallet-ui-desktop-width)] max-w-[calc(100%-2rem)] rounded-2xl border border-border'
              : 'inset-x-0 bottom-0 max-h-[calc(100svh-0.75rem)] rounded-t-2xl border border-b-0 border-border sm:inset-x-auto sm:top-[var(--wallet-ui-desktop-top)] sm:right-[var(--wallet-ui-desktop-right)] sm:bottom-auto sm:max-h-[calc(100svh-var(--wallet-ui-desktop-top)-1rem)] sm:w-[var(--wallet-ui-desktop-width)] sm:rounded-2xl sm:border-b'
        }`}
      >
        {!isCentered && !fillVisibleViewport && (
          <div aria-hidden className="flex justify-center pt-2 sm:hidden">
            <span className="h-1 w-9 rounded-full bg-text-primary/15" />
          </div>
        )}
        {hideHeader ? (
          <h2 id={titleId} className="sr-only">
            {title}
          </h2>
        ) : (
          <header className="flex shrink-0 items-center justify-between px-4 pt-3 pb-3">
            {onBack && (
              <button
                type="button"
                onClick={onBack}
                className="-ml-2 flex h-8 items-center gap-2 rounded-full px-2 text-sm font-medium text-text-secondary transition hover:bg-app hover:text-text-primary focus-visible:bg-app focus-visible:text-text-primary focus-visible:outline-none"
              >
                <span aria-hidden>{'<'}</span>
                Back
              </button>
            )}
            <h2 id={titleId} className={onBack ? 'sr-only' : 'text-base font-medium tracking-tight'}>
              {title}
            </h2>
            <button
              type="button"
              aria-label={`Close ${title === 'Connect a wallet' ? 'wallet picker' : 'account panel'}`}
              onClick={onClose}
              className="flex size-8 items-center justify-center rounded-full text-text-secondary transition hover:bg-app hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              <svg aria-hidden viewBox="0 0 24 24" className="size-4 fill-none stroke-current" strokeWidth="2">
                <path d="m6 6 12 12M18 6 6 18" strokeLinecap="round" />
              </svg>
            </button>
          </header>
        )}
        {toolbar && <div className="shrink-0 px-4 pb-3">{toolbar}</div>}
        <div
          data-wallet-content
          className={`min-h-0 overflow-y-auto overscroll-contain px-4 pb-[max(1rem,env(safe-area-inset-bottom,0px))] ${hideHeader ? 'pt-4' : ''}`}
        >
          {children}
        </div>
      </section>
    </div>,
    document.body
  )
}

export function WalletSurface({ isOpen, ...props }: TWalletSurfaceProps) {
  return isOpen ? <OpenWalletSurface {...props} /> : null
}
