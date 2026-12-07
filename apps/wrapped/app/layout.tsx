import { Providers } from '@wrapped/app/providers'
import type { Metadata } from 'next'
import '@wrapped/app/globals.css'

const title = 'Yearn Wrapped · Your year in yVaults'
const description = 'Your 2026 Yearn story, built from your onchain activity.'
const image = { width: 1200, height: 630, alt: 'yearn wrapped — the Yearn symbol encircled by the words yearn wrapped' }

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_APP_URL || 'https://wrapped.yearn.fi'),
  title,
  description,
  openGraph: {
    type: 'website',
    title,
    description,
    images: [
      { ...image, url: '/wrapped-og-white.gif', type: 'image/gif' },
      { ...image, url: '/wrapped-og-white.png', type: 'image/png' }
    ]
  },
  twitter: { card: 'summary_large_image', title, description, images: [{ ...image, url: '/wrapped-og-white.png' }] },
  robots: { index: false, follow: false }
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
