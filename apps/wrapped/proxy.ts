import { createHmac } from 'node:crypto'
import { NextResponse } from 'next/server'

const limitScript =
  "local n = redis.call('INCR', KEYS[1]); if n == 1 then redis.call('EXPIRE', KEYS[1], 60) end; return n"

function retry(status: number, message: string, seconds: number): Response {
  return Response.json(
    { error: message },
    {
      status,
      headers: { 'Cache-Control': 'private, no-store', 'Retry-After': String(seconds) }
    }
  )
}

export async function proxy(request: Request): Promise<Response> {
  const url = process.env.WRAPPED_RATE_LIMIT_REDIS_URL
  const token = process.env.WRAPPED_RATE_LIMIT_REDIS_TOKEN
  const path = new URL(request.url).pathname
  const group = path.startsWith('/r/') ? 'link' : path === '/og' ? 'og' : 'recap'
  // Link redirects stay available during a store outage. Generation endpoints fail closed at launch.
  const unavailable = () => (group === 'link' ? NextResponse.next() : retry(503, 'Please try again shortly.', 5))
  if (!url || !token) {
    return process.env.WRAPPED_LAUNCHED === '1' || url || token ? unavailable() : NextResponse.next()
  }
  // Vercel overwrites this header at ingress. A self-hosted instance uses one
  // shared bucket unless its trusted ingress provides an equivalent identity.
  const ip = process.env.VERCEL === '1' ? request.headers.get('x-vercel-forwarded-for') : null
  const subject = createHmac('sha256', token)
    .update(ip ?? 'shared')
    .digest('hex')
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(['EVAL', limitScript, 1, `wrapped:limit:${group}:${subject}`]),
      signal: AbortSignal.timeout(2000),
      cache: 'no-store'
    })
    if (!response.ok) return unavailable()
    const { result } = await response.json()
    if (!Number.isSafeInteger(result) || result < 1) return unavailable()
    return result > (group === 'recap' ? 30 : 120)
      ? retry(429, 'Too many requests. Try again in a minute.', 60)
      : NextResponse.next()
  } catch {
    return unavailable()
  }
}

export const config = { matcher: ['/api/recap', '/og', '/r/:path*'] }
