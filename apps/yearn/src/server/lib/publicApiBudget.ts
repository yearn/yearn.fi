import { createHash } from 'node:crypto'
import { Redis } from '@upstash/redis'
import { getRequestIp, json } from '@/server/http'

const budgets = {
  'enso-route': { perIp: 90, global: 4500, perInstance: 300 },
  'enso-balances': { perIp: 60, global: 3000, perInstance: 200 },
  'optimization-vault-state': { perIp: 1200, global: 30_000, perInstance: 3000 }
} as const

type Endpoint = keyof typeof budgets
const windowSeconds = 60
const instanceUsage = new Map<Endpoint, { window: number; count: number }>()

// The keys use one Redis hash slot per endpoint. Check both counters before charging either one.
const spendBudget = `
  local cost = tonumber(ARGV[1])
  local global = tonumber(redis.call('GET', KEYS[1]) or '0')
  if global + cost > tonumber(ARGV[2]) then return 0 end
  if KEYS[2] then
    local client = tonumber(redis.call('GET', KEYS[2]) or '0')
    if client + cost > tonumber(ARGV[3]) then return 0 end
    if redis.call('INCRBY', KEYS[2], cost) == cost then redis.call('EXPIRE', KEYS[2], ARGV[4]) end
  end
  if redis.call('INCRBY', KEYS[1], cost) == cost then redis.call('EXPIRE', KEYS[1], ARGV[4]) end
  return 1
`

function tooManyRequests(headers: HeadersInit): Response {
  const response = json({ error: 'Too many requests. Try again shortly.' }, { status: 429, headers })
  response.headers.set('Retry-After', String(windowSeconds))
  response.headers.set('Cache-Control', 'no-store')
  return response
}

export async function applyPublicApiBudget(
  request: Request,
  endpoint: Endpoint,
  headers: HeadersInit,
  cost = 1
): Promise<Response | undefined> {
  const dedicatedUrl = process.env.UPSTASH_REDIS_REST_URL_RATE_LIMIT
  const dedicatedToken = process.env.UPSTASH_REDIS_REST_TOKEN_RATE_LIMIT
  const isDedicated = !!dedicatedUrl && !!dedicatedToken
  const url = isDedicated ? dedicatedUrl : process.env.UPSTASH_REDIS_REST_URL_DOA
  const token = isDedicated ? dedicatedToken : process.env.UPSTASH_REDIS_REST_TOKEN_DOA
  const budget = budgets[endpoint]
  const window = Math.floor(Date.now() / (windowSeconds * 1000))

  if ((process.env.VERCEL || isDedicated) && url && token) {
    const prefix = `yearn:public-api:{${endpoint}}:${process.env.VERCEL_ENV ?? 'local'}:${window}`
    const ip = getRequestIp(request)
    const keys = ip ? [prefix, `${prefix}:${createHash('sha256').update(ip).digest('hex')}`] : [prefix]
    try {
      const redis = new Redis({ url, token, retry: false, signal: () => AbortSignal.timeout(750) })
      const allowed = await redis.eval(spendBudget, keys, [cost, budget.global, budget.perIp, windowSeconds * 2])
      return allowed === 1 ? undefined : tooManyRequests(headers)
    } catch (error) {
      console.warn('Public API rate-limit datastore unavailable', { endpoint, errorName: (error as Error)?.name })
    }
  }

  const previous = instanceUsage.get(endpoint)
  const count = (previous?.window === window ? previous.count : 0) + cost
  if (count > budget.perInstance) return tooManyRequests(headers)
  instanceUsage.set(endpoint, { window, count })
  return undefined
}
