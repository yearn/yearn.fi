type Ctx = { waitUntil(promise: Promise<unknown>): void }

const CDN_HEADER = 'Vercel-CDN-Cache-Control'
const BROWSER_HEADER = 'x-browser-cache-control'

export async function edgeCached(request: Request, ctx: Ctx, fetch: (request: Request) => Promise<Response>) {
  if (request.method !== 'GET') return fetch(request)
  const cache = (caches as unknown as { default: Cache }).default
  const hit = await cache.match(request)
  if (hit) {
    const response = new Response(hit.body, hit)
    response.headers.set('Cache-Control', response.headers.get(BROWSER_HEADER) ?? '')
    response.headers.delete(BROWSER_HEADER)
    return response
  }
  const response = await fetch(request)
  const cdnCacheControl = response.headers.get(CDN_HEADER)
  if (response.ok && cdnCacheControl) {
    const stored = new Response(response.clone().body, response)
    stored.headers.set(BROWSER_HEADER, response.headers.get('Cache-Control') ?? '')
    stored.headers.set('Cache-Control', cdnCacheControl)
    ctx.waitUntil(cache.put(request, stored))
  }
  return response
}
