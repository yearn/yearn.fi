// biome-ignore lint/suspicious/noTsIgnore: the file only exists after `opennextjs-cloudflare build`
// @ts-ignore
import handler from './.open-next/worker.js'
import { edgeCached } from './edge-cache'
import { type RateLimitEnv, rateLimited } from './rate-limit'

// biome-ignore lint/suspicious/noTsIgnore: the file only exists after `opennextjs-cloudflare build`
// @ts-ignore
export { DOQueueHandler } from './.open-next/worker.js'

type Ctx = { waitUntil(promise: Promise<unknown>): void }

export default {
  fetch(request: Request, env: RateLimitEnv, ctx: Ctx) {
    return edgeCached(request, ctx, async (request) =>
      // Static assets are served before the Worker runs, so a request that gets here is for a missing file.
      new URL(request.url).pathname.startsWith('/_next/static/')
        ? new Response('Not Found', { status: 404 })
        : ((await rateLimited(request, env)) ?? handler.fetch(request, env, ctx))
    )
  }
}
