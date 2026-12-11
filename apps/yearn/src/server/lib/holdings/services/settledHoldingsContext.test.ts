import { beforeEach, describe, expect, it, vi } from 'vitest'
import { loadBundleGrowthContext } from '@/server/lib/holdings/services/bundleGrowthContext'
import type { UserEvents, VaultMetadata } from '@/server/lib/holdings/types'

const serviceMocks = vi.hoisted(() => ({
  fetchUserEvents: vi.fn(),
  getCachedWalletEvents: vi.fn(),
  saveCachedWalletEvents: vi.fn(),
  prefetchGlobalVaultMetadata: vi.fn(),
  fetchMultipleVaultsMetadata: vi.fn(),
  fetchMultipleVaultsPPS: vi.fn(),
  getVaultMetadataFetchFailedVaults: vi.fn(),
  resolveNestedVaultAssetMetadata: vi.fn()
}))

vi.mock('@/server/lib/holdings/services/graphql', () => ({
  fetchUserEvents: serviceMocks.fetchUserEvents
}))

vi.mock('@/server/lib/holdings/services/walletEventCache', () => ({
  getCachedWalletEvents: serviceMocks.getCachedWalletEvents,
  saveCachedWalletEvents: serviceMocks.saveCachedWalletEvents
}))

vi.mock('@/server/lib/holdings/services/vaults', () => ({
  prefetchGlobalVaultMetadata: serviceMocks.prefetchGlobalVaultMetadata,
  fetchMultipleVaultsMetadata: serviceMocks.fetchMultipleVaultsMetadata,
  getVaultMetadataFetchFailedVaults: serviceMocks.getVaultMetadataFetchFailedVaults
}))

vi.mock('@/server/lib/holdings/services/nestedVaultPrices', () => ({
  getNestedVaultPpsIdentifiersFromPriceRequests: vi.fn(() => []),
  mergeVaultIdentifiers: vi.fn((identifiers: unknown[]) => identifiers),
  resolveNestedVaultAssetMetadata: serviceMocks.resolveNestedVaultAssetMetadata
}))

vi.mock('@/server/lib/holdings/services/kong', () => ({
  fetchMultipleVaultsPPS: serviceMocks.fetchMultipleVaultsPPS
}))

import {
  getSettledAddressScopedContext,
  getSettledPpsContext,
  selectEvents
} from '@/server/lib/holdings/services/settledHoldingsContext'

const CACHED_USER = '0x00000000000000000000000000000000000000A1'
const ENVIO_USER = '0x00000000000000000000000000000000000000A2'
const VAULT_ADDRESS = '0x00000000000000000000000000000000000000B1'
const TOKEN_ADDRESS = '0x00000000000000000000000000000000000000C1'

const EVENTS: UserEvents = {
  deposits: [
    {
      id: 'deposit-1',
      vaultAddress: VAULT_ADDRESS,
      chainId: 1,
      blockNumber: 100,
      blockTimestamp: 1_700_000_000,
      logIndex: 1,
      transactionHash: '0xdeposit',
      transactionFrom: CACHED_USER,
      owner: CACHED_USER,
      sender: CACHED_USER,
      assets: '1000000',
      shares: '1000000000000000000'
    }
  ],
  withdrawals: [],
  transfersIn: [],
  transfersOut: []
}

const VAULT_METADATA: VaultMetadata = {
  address: VAULT_ADDRESS.toLowerCase(),
  chainId: 1,
  version: 'v3',
  category: 'volatile',
  token: {
    address: TOKEN_ADDRESS,
    symbol: 'USDC',
    decimals: 6
  },
  decimals: 18
}

describe('getSettledAddressScopedContext wallet event cache', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    serviceMocks.fetchUserEvents.mockResolvedValue(EVENTS)
    serviceMocks.getCachedWalletEvents.mockReset().mockResolvedValueOnce(EVENTS).mockResolvedValueOnce(null)
    serviceMocks.saveCachedWalletEvents.mockResolvedValue(true)
    serviceMocks.prefetchGlobalVaultMetadata.mockResolvedValue(undefined)
    serviceMocks.fetchMultipleVaultsMetadata.mockResolvedValue(
      new Map([[`1:${VAULT_ADDRESS.toLowerCase()}`, VAULT_METADATA]])
    )
    serviceMocks.resolveNestedVaultAssetMetadata.mockImplementation(async (metadata) => metadata)
    serviceMocks.getVaultMetadataFetchFailedVaults.mockReturnValue(0)
    serviceMocks.fetchMultipleVaultsPPS.mockResolvedValue(new Map())
  })

  it('uses the same settled date across bundle batches when UTC midnight passes', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const beforeMidnight = new Date('2026-12-10T23:59:59Z')
    const nextDay = new Date('2026-12-11T00:00:01Z')
    const latestSettledDay = Date.parse('2026-12-09T00:00:00Z') / 1000
    vi.setSystemTime(beforeMidnight)
    serviceMocks.getCachedWalletEvents
      .mockReset()
      .mockResolvedValueOnce(EVENTS)
      .mockResolvedValueOnce(EVENTS)
      .mockImplementationOnce(async () => {
        vi.setSystemTime(nextDay)
        return EVENTS
      })
      .mockResolvedValueOnce(EVENTS)

    try {
      const addresses = [CACHED_USER, ENVIO_USER, VAULT_ADDRESS, TOKEN_ADDRESS]
      const result = await loadBundleGrowthContext(addresses, 'bundle-growth:test')
      expect(result.latestSettledDayTimestamp).toBe(latestSettledDay)
      expect(serviceMocks.getCachedWalletEvents.mock.calls.map(([key]) => [key.userAddress, key.maxTimestamp])).toEqual(
        addresses.map((address) => [address, latestSettledDay + 2 * 86_400 - 1])
      )
    } finally {
      vi.useRealTimers()
    }
  })

  it('feeds cached and Envio events through the same calculators and saves only an Envio miss', async () => {
    const cachedContext = await getSettledAddressScopedContext({ userAddress: CACHED_USER })
    const envioContext = await getSettledAddressScopedContext({ userAddress: ENVIO_USER })
    const activityMaxTimestamp = envioContext.maxTimestamp + 24 * 60 * 60

    expect(envioContext).toEqual({ ...cachedContext, address: ENVIO_USER.toLowerCase() })
    expect(serviceMocks.fetchUserEvents).toHaveBeenCalledOnce()
    expect(serviceMocks.fetchUserEvents).toHaveBeenCalledWith(ENVIO_USER, activityMaxTimestamp)
    expect(serviceMocks.saveCachedWalletEvents).toHaveBeenCalledOnce()
    expect(serviceMocks.saveCachedWalletEvents).toHaveBeenCalledWith(
      { userAddress: ENVIO_USER, maxTimestamp: activityMaxTimestamp },
      EVENTS
    )
  })

  it.each(['cached', 'fetched'] as const)(
    'returns an empty wallet with %s events without waiting for unavailable metadata',
    async (eventSource) => {
      const events: UserEvents = { deposits: [], withdrawals: [], transfersIn: [], transfersOut: [] }
      const metadataPrefetch: { reject?: (error: Error) => void } = {}
      serviceMocks.prefetchGlobalVaultMetadata.mockReturnValueOnce(
        new Promise<void>((_resolve, reject) => {
          metadataPrefetch.reject = reject
        })
      )
      serviceMocks.getCachedWalletEvents.mockReset().mockResolvedValue(eventSource === 'cached' ? events : null)
      serviceMocks.fetchUserEvents.mockResolvedValue(events)
      const context = getSettledAddressScopedContext({ userAddress: CACHED_USER })

      try {
        const result = await Promise.race([context, new Promise<null>((resolve) => setImmediate(() => resolve(null)))])

        expect(result).toMatchObject({
          hasActivity: false,
          timeline: [],
          rawEvents: [],
          rawVaultIdentifiers: [],
          vaultMetadata: new Map(),
          metadataFetchFailedVaults: 0
        })
        expect(serviceMocks.fetchMultipleVaultsMetadata).not.toHaveBeenCalled()
      } finally {
        metadataPrefetch.reject?.(new Error('Kong unavailable'))
        await context
      }
    }
  )

  it('requests PPS for each selected vault', async () => {
    const context = await getSettledAddressScopedContext({ userAddress: CACHED_USER })

    await getSettledPpsContext({
      userAddress: CACHED_USER,
      context
    })

    expect(serviceMocks.fetchMultipleVaultsPPS).toHaveBeenCalledWith([
      { chainId: 1, vaultAddress: VAULT_ADDRESS.toLowerCase() }
    ])
  })

  it('excludes current-day events from the shared PPS scope', async () => {
    const context = await getSettledAddressScopedContext({ userAddress: CACHED_USER })
    const currentDayVault = '0x00000000000000000000000000000000000000B2'
    const currentDayEvent = {
      ...context.rawEvents[0]!,
      id: 'current-day-deposit',
      vaultAddress: currentDayVault,
      familyVaultAddress: currentDayVault,
      blockTimestamp: context.maxTimestamp + 1
    }
    const scopedContext = {
      ...context,
      rawEvents: [...context.rawEvents, currentDayEvent]
    }
    const selection = selectEvents(scopedContext)

    expect(selection.events.map((event) => event.id)).toEqual(['deposit-1', 'current-day-deposit'])

    const ppsContext = await getSettledPpsContext({
      userAddress: CACHED_USER,
      context: scopedContext
    })

    expect(ppsContext.selectedEvents.map((event) => event.id)).toEqual(['deposit-1'])
    expect(ppsContext.selectedVaultIdentifiers).toEqual([
      {
        chainId: 1,
        vaultAddress: VAULT_ADDRESS.toLowerCase()
      }
    ])
    expect(serviceMocks.fetchMultipleVaultsPPS).toHaveBeenCalledWith([
      { chainId: 1, vaultAddress: VAULT_ADDRESS.toLowerCase() }
    ])
  })

  it('reuses an unfiltered in-flight PPS request', async () => {
    const context = await getSettledAddressScopedContext({ userAddress: CACHED_USER })
    const args = {
      userAddress: CACHED_USER,
      context
    }

    await Promise.all([getSettledPpsContext(args), getSettledPpsContext(args)])

    expect(serviceMocks.fetchMultipleVaultsPPS).toHaveBeenCalledOnce()
  })

  it('keeps an explicit empty PPS scope separate from an unfiltered request', async () => {
    const context = await getSettledAddressScopedContext({ userAddress: CACHED_USER })
    const commonArgs = {
      userAddress: CACHED_USER,
      context
    }

    const [emptyContext, allContext] = await Promise.all([
      getSettledPpsContext({ ...commonArgs, vaultIdentifiers: [] }),
      getSettledPpsContext(commonArgs)
    ])

    expect(emptyContext.selectedVaultIdentifiers).toEqual([])
    expect(allContext.selectedVaultIdentifiers).toEqual([{ chainId: 1, vaultAddress: VAULT_ADDRESS.toLowerCase() }])
    expect(serviceMocks.fetchMultipleVaultsPPS).toHaveBeenCalledOnce()
    expect(serviceMocks.fetchMultipleVaultsPPS).toHaveBeenCalledWith([
      { chainId: 1, vaultAddress: VAULT_ADDRESS.toLowerCase() }
    ])
  })
})
