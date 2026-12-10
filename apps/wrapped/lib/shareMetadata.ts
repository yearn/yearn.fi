import type { Metadata } from 'next'

const title = 'Yearn Wrapped · Your year in yVaults'
const description = 'Your 2026 Yearn story, built from your onchain activity.'
const image = { width: 1200, height: 630, alt: 'yearn wrapped — the Yearn symbol encircled by the words yearn wrapped' }

const vercelHost =
  process.env.VERCEL_ENV === 'production'
    ? process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL
    : process.env.VERCEL_URL

export const genericMetadata: Metadata = {
  metadataBase: new URL(
    process.env.NEXT_PUBLIC_APP_URL || (vercelHost ? `https://${vercelHost}` : 'http://localhost:3006')
  ),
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
