import { randomBytes } from 'node:crypto'
import { parseSharedRecap, serializeSharedRecap, shareIdPattern, type TSharedRecap } from '@wrapped/lib/recapShare'

const shareKey = (id: string) => 'wrapped:share:' + id

function shareRedisConfig() {
  const url = process.env.WRAPPED_RATE_LIMIT_REDIS_URL
  const token = process.env.WRAPPED_RATE_LIMIT_REDIS_TOKEN
  return url && token ? { url, token } : null
}

export function canSaveSharedRecap(): boolean {
  return Boolean(shareRedisConfig())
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
  const result = await redisCommand(['SET', shareKey(id), serializeSharedRecap(card), 'NX'], signal)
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
