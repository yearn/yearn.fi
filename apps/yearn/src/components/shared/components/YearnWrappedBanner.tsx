'use client'

import { useLocalStorageValue } from '@react-hookz/web'
import { IconClose } from '@shared/icons/IconClose'
import { cl } from '@shared/utils/cl'
import { createContext, type ReactNode, useContext, useLayoutEffect, useRef } from 'react'

const wrappedUrl = 'https://wrapped.yearn.fi'
const WrappedBannerMinimizedContext = createContext(false)

function YearnWrappedMark({ className }: { className: string }) {
  return (
    <span aria-hidden="true" className={cl('relative grid shrink-0 place-items-center', className)}>
      <span className="size-full bg-current [mask:url(/yearn-wrapped/yearn-wrapped-planet.svg)_center/contain_no-repeat] motion-safe:animate-[yearnWrappedBannerSpin_72s_linear_infinite]" />
      <span className="absolute aspect-[72/84] w-[44%] bg-current [mask:url(/yearn-wrapped/yearn-symbol.svg)_center/contain_no-repeat]" />
    </span>
  )
}

export function YearnWrappedHeaderLink() {
  const isMinimized = useContext(WrappedBannerMinimizedContext)
  if (!isMinimized) return null

  return (
    <a
      href={wrappedUrl}
      aria-label="Open Yearn Wrapped"
      title="Yearn Wrapped"
      className="flex size-11 shrink-0 items-center justify-center rounded-full text-primary transition-opacity hover:opacity-80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary motion-reduce:transition-none"
    >
      <YearnWrappedMark className="size-9" />
    </a>
  )
}

export function YearnWrappedHeader({ children }: { children: ReactNode }) {
  const bannerRef = useRef<HTMLDivElement>(null)
  const { value: isMinimized = false, set: setMinimized } = useLocalStorageValue<boolean>(
    'yearn.fi/wrapped-banner-dismissed-2026',
    { defaultValue: false, initializeWithValue: false }
  )

  useLayoutEffect(() => {
    const banner = bannerRef.current
    const rootStyle = document.documentElement.style
    const updateHeight = () => {
      rootStyle.setProperty('--yearn-wrapped-banner-height', `${banner?.getBoundingClientRect().height ?? 0}px`)
    }

    // The copy can wrap on mobile. Sticky navigation and overlays need the actual height.
    updateHeight()
    const observer = banner ? new ResizeObserver(updateHeight) : undefined
    if (banner) observer?.observe(banner)
    return () => {
      observer?.disconnect()
      rootStyle.removeProperty('--yearn-wrapped-banner-height')
    }
  }, [isMinimized])

  return (
    <WrappedBannerMinimizedContext value={isMinimized}>
      {!isMinimized ? (
        <div ref={bannerRef} data-yearn-wrapped-banner="" className="relative bg-primary text-white">
          <a
            href={wrappedUrl}
            className="block transition-colors hover:bg-primary-600 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-white motion-reduce:transition-none"
          >
            <div className="mx-auto flex max-w-[1232px] items-center justify-center gap-2.5 py-2 pr-12 pl-3 sm:gap-4 sm:px-16">
              <YearnWrappedMark className="size-10.5 sm:size-12" />
              <p className="min-w-0 text-pretty text-sm leading-5">
                <strong>Introducing Yearn Wrapped:</strong> A visual overview of your year using Yearn Vaults. Click
                here to dive into yours.
              </p>
            </div>
          </a>
          <button
            type="button"
            aria-label="Minimize Yearn Wrapped banner"
            onClick={() => setMinimized(true)}
            className="absolute top-1/2 right-1 flex size-11 -translate-y-1/2 items-center justify-center rounded-md text-white transition-colors hover:bg-white/15 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-white motion-reduce:transition-none sm:right-3"
          >
            <IconClose />
          </button>
        </div>
      ) : null}
      {children}
    </WrappedBannerMinimizedContext>
  )
}
