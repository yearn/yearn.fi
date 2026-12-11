import { createHmac, randomBytes } from 'node:crypto'
import { isIP } from 'node:net'
import { parseSharedRecap, serializeSharedRecap, shareIdPattern, type TSharedRecap } from '@wrapped/lib/recapShare'

const shareKey = (id: string) => 'wrapped:share:' + id
const shareCountKey = shareKey('created-count')
const sharesPerWindow = 12
export const shareWindowSeconds = 60

const checkShareCreation = `
  if tonumber(redis.call('GET', KEYS[1]) or '0') >= tonumber(ARGV[1]) then
    return -1
  end
  local count = redis.call('INCR', KEYS[2])
  if count == 1 then
    redis.call('EXPIRE', KEYS[2], ARGV[2])
  end
  return count
`

const storeSharedCard = `
  if tonumber(redis.call('GET', KEYS[1]) or '0') >= tonumber(ARGV[1]) then
    return 'full'
  end
  if not redis.call('SET', KEYS[2], ARGV[2], 'NX') then
    return 'collision'
  end
  redis.call('INCR', KEYS[1])
  return 'OK'
`

function shareCapacity() {
  const raw = process.env.WRAPPED_SHARE_MAX_CARDS?.trim()
  if (!raw) return 100_000
  const capacity = Number(raw)
  if (!Number.isSafeInteger(capacity) || capacity <= 0) throw new Error('Invalid shared recap capacity')
  return capacity
}

function shareRedisConfig() {
  const url = process.env.WRAPPED_RATE_LIMIT_REDIS_URL
  const token = process.env.WRAPPED_RATE_LIMIT_REDIS_TOKEN
  return url && token ? { url, token } : null
}

export function canSaveSharedRecap(): boolean {
  return Boolean(shareRedisConfig())
}

export async function checkSharedRecapCreation(request: Request): Promise<'allowed' | 'limited' | 'full'> {
  const config = shareRedisConfig()
  if (!config) throw new Error('Share Redis is unavailable')
  // Outside Vercel, don't treat request-supplied forwarding headers as a client identity.
  const ip = process.env.VERCEL ? request.headers.get('x-vercel-forwarded-for')?.split(',')[0]?.trim() : undefined
  const client = ip && isIP(ip) ? createHmac('sha256', config.token).update(ip).digest('hex') : 'unknown'
  const result = await redisCommand(
    ['EVAL', checkShareCreation, 2, shareCountKey, shareKey('limit:' + client), shareCapacity(), shareWindowSeconds],
    request.signal
  )
  if (result === -1) return 'full'
  if (typeof result !== 'number' || !Number.isSafeInteger(result) || result <= 0)
    throw new Error('Invalid share rate limit response')
  return result > sharesPerWindow ? 'limited' : 'allowed'
}

async function redisCommand(command: readonly (string | number)[], signal?: AbortSignal): Promise<unknown> {
  const config = shareRedisConfig()
  if (!config) throw new Error('Share Redis is unavailable')
  const timeout = AbortSignal.timeout(5000)
  const response = await fetch(config.url, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + config.token, 'Content-Type': 'application/json' },
    body: JSON.stringify(command),
    cache: 'no-store',
    redirect: 'error',
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout
  })
  if (!response.ok) throw new Error('Share Redis is unavailable')
  const reply: { result?: unknown; error?: unknown } = await response.json()
  if (reply.error || !Object.hasOwn(reply, 'result')) throw new Error('Share Redis command failed')
  return reply.result
}

export async function saveSharedRecap(card: TSharedRecap, signal: AbortSignal) {
  const id = randomBytes(12).toString('base64url')
  const result = await redisCommand(
    ['EVAL', storeSharedCard, 2, shareCountKey, shareKey(id), shareCapacity(), serializeSharedRecap(card)],
    signal
  )
  if (result === 'full') return null
  if (result !== 'OK') throw new Error('Failed to save shared recap')
  return { id }
}

export async function loadSharedRecap(id: string): Promise<TSharedRecap | null> {
  if (!shareIdPattern.test(id)) return null
  const value = await redisCommand(['GET', shareKey(id)])
  if (value === null) return null
  if (typeof value !== 'string') throw new Error('Invalid shared recap')
  return parseSharedRecap(value)
}
