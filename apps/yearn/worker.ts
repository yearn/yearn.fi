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
    return edgeCached(
      request,
      ctx,
      async (request) => (await rateLimited(request, env)) ?? handler.fetch(request, env, ctx)
    )
  }
}
