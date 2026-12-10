import { describe, expect, it, vi } from 'vitest'
import { rateLimited } from './rate-limit'

const request = (path: string, ip: string | null = '203.0.113.1') =>
  new Request(`https://yearn.fi${path}`, { headers: ip ? { 'cf-connecting-ip': ip } : {} })
const limiter = (success: boolean) => ({ limit: vi.fn(async (_options: { key: string }) => ({ success })) })

describe('rateLimited', () => {
  it.each([
    ['/api/holdings/portfolio', 'RL_HOLDINGS_PORTFOLIO'],
    ['/api/holdings/progress', 'RL_HOLDINGS_PROGRESS'],
    ['/api/holdings/pnl/simple-history', 'RL_HOLDINGS'],
    ['/api/enso/bridge-status', 'RL_ENSO_BRIDGE_STATUS'],
    ['/api/enso/route', 'RL_ENSO'],
    ['/api/merkl/rewards', 'RL_MERKL'],
    ['/api/status', 'RL_STATUS'],
    ['/api/optimization/change', 'RL_OPTIMIZATION']
  ])('counts %s against %s by client IP', async (path, binding) => {
    const rule = limiter(true)

    expect(await rateLimited(request(path), { [binding]: rule }, true)).toBeUndefined()
    expect(rule.limit).toHaveBeenCalledWith({ key: '203.0.113.1' })
  })

  it('returns 429 over the limit when enforcing, and only logs otherwise', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

    const enforced = await rateLimited(request('/api/merkl/rewards'), { RL_MERKL: limiter(false) }, true)
    const logOnly = await rateLimited(request('/api/merkl/rewards'), { RL_MERKL: limiter(false) }, false)

    expect(enforced?.status).toBe(429)
    expect(logOnly).toBeUndefined()
    expect(warn).toHaveBeenCalledTimes(2)
    warn.mockRestore()
  })

  it('skips paths without a rule, requests without an IP and missing bindings', async () => {
    const rule = limiter(false)

    expect(await rateLimited(request('/api/prices/spot'), { RL_STATUS: rule }, true)).toBeUndefined()
    expect(await rateLimited(request('/api/status', null), { RL_STATUS: rule }, true)).toBeUndefined()
    expect(await rateLimited(request('/api/status'), {}, true)).toBeUndefined()
    expect(rule.limit).not.toHaveBeenCalled()
  })
})
