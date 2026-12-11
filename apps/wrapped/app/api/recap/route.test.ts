import { POST } from '@wrapped/app/api/recap/route'
import { loadLiveBundle } from '@wrapped/server/recap'
import { loadStoredBundle } from '@wrapped/server/storedBundle'
import { MAX_WRAPPED_BUNDLE_WALLETS } from '@yearn/wrapped-contract'
import { expect, it, vi } from 'vitest'

vi.mock('@wrapped/server/recap', () => ({ loadLiveBundle: vi.fn() }))
vi.mock('@wrapped/server/storedBundle', () => ({ loadStoredBundle: vi.fn() }))

it('rejects a body above the byte cap before either recap source is called', async () => {
  const response = await POST(
    new Request('https://wrapped.test/api/recap', {
      method: 'POST',
      body: JSON.stringify({ addresses: ['0x' + '1'.repeat(40)], padding: 'é'.repeat(2500) })
    })
  )
  expect(response.status).toBe(413)
  expect(loadStoredBundle).not.toHaveBeenCalled()
  expect(loadLiveBundle).not.toHaveBeenCalled()
})

it('rejects a bundle above the Wrapped cap before loading any wallet', async () => {
  const addresses = Array.from(
    { length: MAX_WRAPPED_BUNDLE_WALLETS + 1 },
    (_, i) => '0x' + (i + 1).toString(16).padStart(40, '0')
  )
  const response = await POST(
    new Request('https://wrapped.test/api/recap', {
      method: 'POST',
      body: JSON.stringify({ addresses })
    })
  )
  expect(response.status).toBe(400)
  expect(loadStoredBundle).not.toHaveBeenCalled()
  expect(loadLiveBundle).not.toHaveBeenCalled()
})
