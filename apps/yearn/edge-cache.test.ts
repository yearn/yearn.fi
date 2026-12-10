import { beforeEach, describe, expect, it, vi } from 'vitest'
import { edgeCached } from './edge-cache'

const store = new Map<string, Response>()
const ctx = { waitUntil: (promise: Promise<unknown>) => void promise }
const cdnResponse = () =>
  new Response('fresh', {
    headers: {
      'Vercel-CDN-Cache-Control': 'public, s-maxage=30',
      'Cache-Control': 'public, max-age=0, must-revalidate'
    }
  })

beforeEach(() => {
  store.clear()
  vi.stubGlobal('caches', {
    default: {
      match: async (request: Request) => store.get(request.url)?.clone(),
      put: async (request: Request, response: Response) => void store.set(request.url, response)
    }
  })
})

describe('edgeCached', () => {
  it('serves a repeated GET from the cache with the browser header restored', async () => {
    const origin = vi.fn(async (_request: Request) => cdnResponse())

    await edgeCached(new Request('https://yearn.fi/api/status'), ctx, origin)
    await new Promise((resolve) => setTimeout(resolve))
    const second = await edgeCached(new Request('https://yearn.fi/api/status'), ctx, origin)

    expect(origin).toHaveBeenCalledOnce()
    expect(store.get('https://yearn.fi/api/status')?.headers.get('Cache-Control')).toBe('public, s-maxage=30')
    expect(second.headers.get('Cache-Control')).toBe('public, max-age=0, must-revalidate')
    expect(second.headers.get('x-browser-cache-control')).toBeNull()
    await expect(second.text()).resolves.toBe('fresh')
  })

  it('does not cache errors, POSTs or responses without the CDN header', async () => {
    const origin = vi.fn(async (request: Request) =>
      request.url.endsWith('/plain')
        ? new Response('x')
        : new Response('x', { status: 500, headers: { 'Vercel-CDN-Cache-Control': 'public, s-maxage=30' } })
    )
    const requests = () => [
      new Request('https://yearn.fi/api/status'),
      new Request('https://yearn.fi/api/plain'),
      new Request('https://yearn.fi/api/optimization/vault-state', { method: 'POST', body: '{}' })
    ]

    for (const request of [...requests(), ...requests()]) await edgeCached(request, ctx, origin)

    expect(origin).toHaveBeenCalledTimes(6)
    expect(store.size).toBe(0)
  })
})
