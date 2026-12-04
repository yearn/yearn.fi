import { connectOrigins, withBrowserCsp } from '@yearn/site-header/browser-csp'
import type { NextRequest } from 'next/server'
import { FRAME_ANCESTORS } from '@/config/frameAncestors'
import { supportedWalletChains } from '@/config/supportedChains'
import { getTransportRpcUrlsForChain } from '@/config/wagmiTransports'

export function proxy(request: NextRequest) {
  return withBrowserCsp(request, {
    frameAncestors: FRAME_ANCESTORS,
    connect: connectOrigins([
      ...supportedWalletChains.flatMap(getTransportRpcUrlsForChain),
      process.env.NEXT_PUBLIC_KONG_REST_URL ?? 'https://kong.yearn.fi',
      process.env.NEXT_PUBLIC_CLUSTERS_API_URL ?? 'https://api.clusters.xyz',
      'https://api.llama.fi',
      'https://api.curve.finance',
      'https://api.relay.link',
      'https://api.merkl.xyz',
      'https://cdn.jsdelivr.net',
      'https://yvusd-api.yearn.fi'
    ])
  })
}

export const config = {
  matcher: ['/((?!api/|proxy/|_next/|.*\\.[^/]+$).*)']
}
