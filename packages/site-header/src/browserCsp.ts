import { type NextRequest, NextResponse } from 'next/server'

const WALLET_ORIGINS = [
  'https://*.walletconnect.org',
  'https://*.walletconnect.com',
  'wss://*.walletconnect.org',
  'wss://*.walletconnect.com',
  'https://*.reown.com',
  'https://api.web3modal.com',
  'https://api.web3modal.org'
]

export function connectOrigins(urls: (string | undefined)[]): string[] {
  return urls.flatMap((value) => {
    if (!value) return []
    try {
      const url = new URL(value)
      return ['https:', 'wss:'].includes(url.protocol) ? [url.origin] : []
    } catch {
      return []
    }
  })
}

export function withBrowserCsp(
  request: NextRequest,
  options: { frameAncestors: readonly string[]; connect: readonly string[] }
): NextResponse {
  if (process.env.NODE_ENV === 'development') return NextResponse.next()

  const nonce = crypto.randomUUID().replaceAll('-', '')
  const extraOrigins = connectOrigins(process.env.YEARN_CSP_CONNECT_ORIGINS?.split(/\s+/) ?? [])
  const connect = [...new Set(["'self'", ...WALLET_ORIGINS, ...options.connect, ...extraOrigins])]
  const policy = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'`,
    "script-src-attr 'none'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' https: data: blob:",
    "font-src 'self' https: data:",
    "media-src 'self' https: blob:",
    "frame-src 'self' https:",
    "worker-src 'self' blob:",
    `connect-src ${connect.join(' ')}`,
    `frame-ancestors ${options.frameAncestors.join(' ')}`,
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'"
  ].join('; ')

  const headers = new Headers(request.headers)
  headers.set('content-security-policy', policy)
  headers.set('x-yearn-csp-nonce', nonce)
  const response = NextResponse.next({ request: { headers } })
  response.headers.set('Content-Security-Policy', policy)
  response.headers.set('Cache-Control', 'private, no-store')
  return response
}
