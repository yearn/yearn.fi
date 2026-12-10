type RateLimit = { limit(options: { key: string }): Promise<{ success: boolean }> }
export type RateLimitEnv = Partial<Record<(typeof RULES)[number]['binding'], RateLimit>>

const ENFORCE = false

const RULES = [
  { binding: 'RL_HOLDINGS_PORTFOLIO', match: (path: string) => path === '/api/holdings/portfolio' },
  { binding: 'RL_HOLDINGS_PROGRESS', match: (path: string) => path === '/api/holdings/progress' },
  {
    binding: 'RL_HOLDINGS',
    match: (path: string) =>
      [
        '/api/holdings/history',
        '/api/holdings/protocol-return/history',
        '/api/holdings/pnl/simple-history',
        '/api/holdings/breakdown',
        '/api/holdings/activity',
        '/api/holdings/activity-facets'
      ].includes(path)
  },
  { binding: 'RL_ENSO_BRIDGE_STATUS', match: (path: string) => path === '/api/enso/bridge-status' },
  {
    binding: 'RL_ENSO',
    match: (path: string) => ['/api/enso/status', '/api/enso/balances', '/api/enso/route'].includes(path)
  },
  { binding: 'RL_MERKL', match: (path: string) => path === '/api/merkl/rewards' },
  { binding: 'RL_STATUS', match: (path: string) => path === '/api/status' },
  { binding: 'RL_OPTIMIZATION', match: (path: string) => path.startsWith('/api/optimization/') }
] as const

export async function rateLimited(request: Request, env: RateLimitEnv, enforce = ENFORCE) {
  const path = new URL(request.url).pathname
  const rule = RULES.find((rule) => rule.match(path))
  const ip = request.headers.get('cf-connecting-ip')
  const limiter = rule && env[rule.binding]
  if (!limiter || !ip || (await limiter.limit({ key: ip })).success) return undefined
  console.warn(JSON.stringify({ event: 'rate_limit', rule: rule.binding, path, ip, enforced: enforce }))
  return enforce ? new Response('Too Many Requests', { status: 429, headers: { 'Retry-After': '60' } }) : undefined
}
