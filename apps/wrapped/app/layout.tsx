import { Providers } from '@wrapped/app/providers'
import type { Metadata } from 'next'
import '@wrapped/app/globals.css'

export const metadata: Metadata = {
  title: 'Yearn Wrapped · Your year in yVaults',
  description: 'Your 2026 Yearn story, built from your onchain activity.',
  robots: { index: process.env.WRAPPED_LAUNCHED === '1', follow: process.env.WRAPPED_LAUNCHED === '1' }
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-theme="light">
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  )
}
