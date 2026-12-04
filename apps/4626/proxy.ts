import { RPC_URLS } from '@erc4626/lib/rpc'
import { connectOrigins, withBrowserCsp } from '@yearn/site-header/browser-csp'
import type { NextRequest } from 'next/server'

export function proxy(request: NextRequest) {
  return withBrowserCsp(request, {
    frameAncestors: ["'self'", 'https://app.safe.global'],
    connect: connectOrigins([...Object.values(RPC_URLS), 'https://kong.yearn.fi', 'https://yearn.fi'])
  })
}

export const config = {
  matcher: ['/((?!api/|proxy/|_next/|.*\\.[^/]+$).*)']
}
