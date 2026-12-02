'use client'

import { SiteHeader } from '@yearn/site-header'
import { IconBurgerPlain } from '@yearn/site-header/icons/IconBurgerPlain'
import { IconMoon } from '@yearn/site-header/icons/IconMoon'
import { IconSun } from '@yearn/site-header/icons/IconSun'
import { MobileNavMenu } from '@yearn/site-header/mobile'
import { setThemePreference, useThemePreference } from '@yearn/site-header/theme'
import { formatWalletAddress, useWalletDrawer } from '@yearn/wallet-ui'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { useAccount } from 'wagmi'

export function WrappedHeader({ address, onHome }: { address?: string; onHome?: () => void }) {
  const [menuOpen, setMenuOpen] = useState(false)
  const isDarkTheme = useThemePreference() !== 'light'
  const toggleTheme = () => setThemePreference(isDarkTheme ? 'light' : 'soft-dark')
  const { address: connected } = useAccount()
  const { openWalletDrawer } = useWalletDrawer()
  const router = useRouter()
  const experiments = address ? `/experiments?address=${encodeURIComponent(address)}` : '/experiments'
  return (
    <SiteHeader
      siteBaseUrl="https://yearn.fi"
      isDarkTheme={isDarkTheme}
      actions={
        <>
          <Link href="/" onClick={onHome} className="px-2 py-2 text-sm font-medium">
            Wrapped
          </Link>
          <Link href={experiments} className="px-2 py-2 text-sm text-text-secondary">
            Explore ideas
          </Link>
          <button
            type="button"
            aria-label={isDarkTheme ? 'Switch to light mode' : 'Switch to dark mode'}
            onClick={toggleTheme}
            className="hidden size-11 items-center justify-center rounded-full text-text-secondary hover:text-text-primary md:inline-flex"
          >
            {isDarkTheme ? <IconSun className="size-5" /> : <IconMoon className="size-5" />}
          </button>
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
