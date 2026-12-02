import type { NextConfig } from 'next'
import { PHASE_PRODUCTION_BUILD } from 'next/constants'
import { wrappedSite } from './lib/site'
import { closingObservation } from './server/featuredObservation'

const config: NextConfig = {
  poweredByHeader: false,

  outputFileTracingIncludes: { '/og': ['./public/personas/*.png'] },
  transpilePackages: ['@yearn/wallet-ui', '@yearn/wrapped-contract', '@yearn/site-header'],
  turbopack: {
    resolveAlias: { '@safe-global/safe-apps-sdk': '../../node_modules/@safe-global/safe-apps-sdk/dist/esm' }
  },
  async headers() {
    return [
      {
        source: process.env.WRAPPED_LAUNCHED === '1' ? '/api/:path*' : '/:path*',
        headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }]
      },
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Content-Security-Policy', value: "frame-ancestors 'self' https://app.safe.global" }
        ]
      }
    ]
  }
}
export default async function wrappedConfig(phase: string): Promise<NextConfig> {
  const building = phase === PHASE_PRODUCTION_BUILD
  if (building && process.env.WRAPPED_LAUNCHED === '1' && (process.env.WRAPPED_SHARE_SECRET?.length ?? 0) < 32)
    throw new Error('Set a strong WRAPPED_SHARE_SECRET before launching Wrapped.')
  return {
    ...config,
    env: {
      NEXT_PUBLIC_APP_URL: wrappedSite().href,
      ...(building ? { NEXT_PUBLIC_WRAPPED_CLOSING_PPS: JSON.stringify(await closingObservation()) } : {})
    }
  }
}
