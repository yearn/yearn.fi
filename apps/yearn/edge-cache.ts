type Ctx = { waitUntil(promise: Promise<unknown>): void }

const CDN_HEADER = 'Vercel-CDN-Cache-Control'
const BROWSER_HEADER = 'x-browser-cache-control'
const DEFAULT_CACHE_CONTROL = 'public, max-age=0, must-revalidate'
const CDN_ONLY_DIRECTIVE = /^(s-maxage|stale-while-revalidate)=/i
// next.config.ts sets these on routes Next renders; config redirects and worker-made responses skip it.
const SECURITY_HEADERS = {
  'Strict-Transport-Security': 'max-age=63072000; includeSubDomains; preload',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin'
}

// Vercel's edge keeps s-maxage and stale-while-revalidate for itself and defaults a missing header.
function browserCacheControl(value: string | null): string {
  const directives = (value ?? '')
    .split(',')
    .map((directive) => directive.trim())
    .filter((directive) => directive && !CDN_ONLY_DIRECTIVE.test(directive))
  return directives.join(', ') || DEFAULT_CACHE_CONTROL
}

// Prerendered pages reference build-specific chunks, so they stay out of a cache a deploy does not purge.
function cdnCacheControl(response: Response): string | null {
  const explicit = response.headers.get(CDN_HEADER)
  const cacheControl = response.headers.get('Cache-Control')
  if (explicit) return explicit
  if (response.headers.has('x-nextjs-cache') || response.headers.has('x-nextjs-prerender')) return null
  return cacheControl && /(^|,)\s*s-maxage=/i.test(cacheControl) ? cacheControl : null
}

function forBrowser(response: Response, cacheControl = response.headers.get('Cache-Control')): Response {
  const result = new Response(response.body, response)
  result.headers.set('Cache-Control', browserCacheControl(cacheControl))
  result.headers.delete(CDN_HEADER)
  result.headers.delete(BROWSER_HEADER)
  Object.entries(SECURITY_HEADERS)
    .filter(([name]) => !result.headers.has(name))
    .forEach(([name, value]) => {
      result.headers.set(name, value)
    })
  return result
}

export async function edgeCached(request: Request, ctx: Ctx, fetch: (request: Request) => Promise<Response>) {
  if (request.method !== 'GET') return forBrowser(await fetch(request))
  const cache = (caches as unknown as { default: Cache }).default
  const hit = await cache.match(request)
  if (hit) return forBrowser(hit, hit.headers.get(BROWSER_HEADER))
  const response = await fetch(request)
  const cdn = cdnCacheControl(response)
  if (response.ok && cdn) {
    const stored = new Response(response.clone().body, response)
    stored.headers.set(BROWSER_HEADER, browserCacheControl(response.headers.get('Cache-Control')))
    stored.headers.set('Cache-Control', cdn)
    stored.headers.delete(CDN_HEADER)
    ctx.waitUntil(cache.put(request, stored))
  }
  return forBrowser(response)
}
