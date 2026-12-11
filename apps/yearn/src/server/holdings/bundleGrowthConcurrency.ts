import { randomUUID } from 'node:crypto'
import { getHoldingsRedisClient } from '@/server/lib/holdings/storage/redis'

const MAX_LOCAL_REQUESTS = 4
const MAX_SHARED_REQUESTS = 16
const LEASE_MS = 10 * 60 * 1000
const LEASE_KEY = 'holdings:bundle-growth:active:v1'
const local = { active: 0 }

// Prune expired leases and claim a slot atomically across workers using the shared store.
const ACQUIRE_LEASE = `
local key = KEYS[1]
local now = tonumber(ARGV[1])
local ttl = tonumber(ARGV[2])
redis.call('ZREMRANGEBYSCORE', key, '-inf', now)
if redis.call('ZCARD', key) >= tonumber(ARGV[3]) then return 0 end
redis.call('ZADD', key, now + ttl, ARGV[4])
redis.call('PEXPIRE', key, ttl)
return 1
`

export async function acquireBundleGrowthSlot(): Promise<(() => Promise<void>) | null> {
  if (local.active >= MAX_LOCAL_REQUESTS) return null
  local.active += 1
  const releaseLocal = () => {
    local.active -= 1
  }
  const fallback = async () => releaseLocal()

  try {
    const redis = getHoldingsRedisClient()
    if (!redis) return fallback

    const lease = randomUUID()
    const acquired = await redis.eval(ACQUIRE_LEASE, [LEASE_KEY], [Date.now(), LEASE_MS, MAX_SHARED_REQUESTS, lease])
    if (acquired !== 1) {
      releaseLocal()
      return null
    }

    return async () => {
      // Release by token so a late response cannot release someone else's slot.
      try {
        await redis.zrem(LEASE_KEY, lease)
      } catch {
        // An interrupted worker or failed release leaves only a short-lived lease.
      } finally {
        releaseLocal()
      }
    }
  } catch {
    // Redis is optional for holdings. Keep the worker's own cap if it is unavailable.
    return fallback
  }
}
