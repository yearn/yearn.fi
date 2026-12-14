import { xShareUrl } from '@wrapped/lib/shareLayout'
import { expect, it } from 'vitest'

it('posts an opaque summary link on X without adding a wallet address', () => {
  const shared = new URL('https://wrapped.yearn.fi/s/0123456789abcdef')
  const intent = new URL(xShareUrl(shared))
  expect(intent.origin + intent.pathname).toBe('https://x.com/intent/post')
  expect(intent.searchParams.get('text')).toBe('My @yearnfi Wrapped')
  expect(intent.searchParams.get('url')).toBe(shared.href)
})
