import { RPC_URL } from '@ybold/lib/rpc'
import { connectOrigins, withBrowserCsp } from '@yearn/site-header/browser-csp'
import type { NextRequest } from 'next/server'

export function proxy(request: NextRequest) {
  return withBrowserCsp(request, {
    frameAncestors: ["'self'", 'https://app.safe.global'],
    connect: connectOrigins([RPC_URL, 'https://kong.yearn.fi'])
  })
}

export const config = {
  matcher: ['/((?!api/|proxy/|_next/|.*\\.[^/]+$).*)']
}
