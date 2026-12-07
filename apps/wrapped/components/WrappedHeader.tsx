'use client'

import { BundlePicker } from '@wrapped/components/BundlePicker'
import { WalletLookup } from '@wrapped/components/WalletLookup'
import { SiteHeader } from '@yearn/site-header'
import { IconBurgerPlain } from '@yearn/site-header/icons/IconBurgerPlain'
import { IconMoon } from '@yearn/site-header/icons/IconMoon'
import { IconSun } from '@yearn/site-header/icons/IconSun'
import { IconWallet } from '@yearn/site-header/icons/IconWallet'
import { MobileNavMenu } from '@yearn/site-header/mobile'
import { setThemePreference, useThemePreference } from '@yearn/site-header/theme'
import { formatWalletAddress, useWalletDrawer } from '@yearn/wallet-ui'
import { useRouter } from 'next/navigation'
import { useRef, useState } from 'react'
import { useAccount } from 'wagmi'

export function WrappedHeader({
  viewedWallet,
  walletTitle,
  onConnect,
  onHome
}: {
  viewedWallet?: string
  walletTitle?: string
  onConnect: () => void
  onHome: () => void
}) {
  const walletMenu = useRef<HTMLDivElement>(null)
  const closeWalletMenu = () => walletMenu.current?.hidePopover()
  const [menuOpen, setMenuOpen] = useState(false)
  const isDarkTheme = useThemePreference() !== 'light'
  const toggleTheme = () => setThemePreference(isDarkTheme ? 'light' : 'soft-dark')
  const { address: connected } = useAccount()
  const { openWalletDrawer } = useWalletDrawer()
  const router = useRouter()
  return (
    <SiteHeader
      siteBaseUrl="https://yearn.fi"
      isDarkTheme={isDarkTheme}
      actions={
        <>
          <button
            type="button"
            aria-label={isDarkTheme ? 'Switch to light mode' : 'Switch to dark mode'}
            onClick={toggleTheme}
            className="hidden size-11 items-center justify-center rounded-full text-text-secondary hover:text-text-primary md:inline-flex"
          >
            {isDarkTheme ? <IconSun className="size-5" /> : <IconMoon className="size-5" />}
          </button>
          {viewedWallet ? (
            <>
              <button
                type="button"
                title={walletTitle ?? viewedWallet}
                aria-label={`Change wallet: ${viewedWallet}`}
                popoverTarget="wrapped-wallet-menu"
                className="wallet-switch inline-flex h-9 min-w-0 max-w-[39vw] items-center gap-2 rounded-lg bg-surface-secondary px-3 text-sm text-text-primary md:max-w-60"
              >
                <IconWallet aria-hidden="true" className="size-4 shrink-0" />
                <span className="truncate">{viewedWallet}</span>
                <svg
                  aria-hidden="true"
                  className="size-4 shrink-0"
                  width="20"
                  height="20"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M4 8h15m-4-4 4 4-4 4M20 16H5m4-4-4 4 4 4" />
                </svg>
              </button>
              <div
                id="wrapped-wallet-menu"
                ref={walletMenu}
                popover="auto"
                role="dialog"
                aria-label="Change wallet"
                className="wallet-switch-menu"
              >
                <WalletLookup inputId="switch-wallet-address" onSelect={closeWalletMenu} />
                <BundlePicker onSelect={closeWalletMenu} />
                <button
                  type="button"
                  onClick={() => {
                    closeWalletMenu()
                    onConnect()
                  }}
                >
                  {connected ? `Use connected wallet · ${formatWalletAddress(connected)}` : 'Connect wallet'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    closeWalletMenu()
                    onHome()
                  }}
                >
                  Back to home
                </button>
              </div>
            </>
          ) : (
            <button
              type="button"
              onClick={onConnect}
              className="flex h-11 shrink-0 items-center rounded-lg focus-visible:outline-2 focus-visible:outline-primary"
            >
              <span className="inline-flex h-8 items-center justify-center gap-2 rounded-lg bg-text-primary px-3 text-sm text-surface transition-colors hover:bg-text-primary/90 md:w-36">
                <IconWallet aria-hidden="true" className="size-4" />
                Connect wallet
              </span>
            </button>
          )}
          <button
            type="button"
            className="size-11 rounded-lg p-2.5 md:hidden"
            data-mobile-nav-trigger
            aria-label="Open navigation menu"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen(true)}
          >
            <IconBurgerPlain className="size-6" />
          </button>
        </>
      }
    >
      <MobileNavMenu
        isOpen={menuOpen}
        onClose={() => setMenuOpen(false)}
        siteBaseUrl="https://yearn.fi"
        isDarkTheme={isDarkTheme}
        onThemeToggle={toggleTheme}
        walletIdentity={connected && formatWalletAddress(connected)}
        onWalletClick={() => {
          setMenuOpen(false)
          if (connected) router.push(`/?address=${connected}`)
          else openWalletDrawer()
        }}
      />
    </SiteHeader>
  )
}
