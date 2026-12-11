import config from '@wrapped/next.config'
import { expect, it } from 'vitest'

it('keeps the Yearn enforcement baseline and the Wrapped framing and crawler rules', async () => {
  const [rule] = (await config.headers?.()) ?? []
  expect(rule?.source).toBe('/:path*')
  const headers = new Map(rule?.headers.map(({ key, value }) => [key, value]))
  expect(headers.get('Content-Security-Policy')?.split('; ')).toEqual(
    expect.arrayContaining([
      "frame-ancestors 'self' https://app.safe.global",
      "script-src 'self' 'unsafe-inline' 'unsafe-eval' blob:",
      "object-src 'none'",
      "base-uri 'none'",
      "form-action 'self'"
    ])
  )
  expect(headers.get('X-Content-Type-Options')).toBe('nosniff')
  expect(headers.get('Referrer-Policy')).toBe('strict-origin-when-cross-origin')
  expect(headers.get('X-Robots-Tag')).toBe('noindex, nofollow')
})
