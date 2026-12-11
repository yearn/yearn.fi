import { expect, it, vi } from 'vitest'
import { GET } from '@/server/holdings/settledDay'

it('returns the server’s last settled UTC day without a wallet or stale HTTP caching', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  try {
    vi.setSystemTime(new Date('2026-12-11T00:00:01Z'))
    const response = GET()
    expect(response.headers.get('Cache-Control')).toBe('no-store')
    expect(await response.json()).toEqual({ date: '2026-12-10' })

    vi.setSystemTime(new Date('2026-12-10T23:59:59Z'))
    expect(await GET().json()).toEqual({ date: '2026-12-09' })
  } finally {
    vi.useRealTimers()
  }
})
