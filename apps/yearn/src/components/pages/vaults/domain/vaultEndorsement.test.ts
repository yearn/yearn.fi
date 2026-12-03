import { WidgetActionType } from '@pages/vaults/types'
import { YVBTC_UNLOCKED_ADDRESS } from '@pages/vaults/utils/yvBtc'
import { YVUSD_LOCKED_ADDRESS, YVUSD_UNLOCKED_ADDRESS } from '@pages/vaults/utils/yvUsd'
import { kongVaultSnapshotSchema } from '@shared/utils/schemas/kongVaultSnapshotSchema'
import { describe, expect, it } from 'vitest'
import { isUnendorsedVault } from './vaultEndorsement'
import { requiresNonYearnAcknowledgement } from './vaultWarnings'

const ADDRESS = '0x1111111111111111111111111111111111111111'
const YEARN_GOVERNANCE = '0xFEB4acf3df3cDEA7399794D0869ef76A6EfAff52'
const OTHER_GOVERNANCE = '0x2222222222222222222222222222222222222222'
const OLD_REGISTRY = '0x50c1a2eA0a861A967D9d0FFE2AE4012c2E053804'
const CURRENT_REGISTRY = '0xaF1f5e1c19cB68B30aAD73846eFfDf78a5863319'

const CMS_META = {
  type: 'Experimental Yearn Vault',
  kind: 'Legacy',
  category: 'Volatile',
  inclusion: { isYearn: true }
}

// Raw Kong responses go through the schema so the tests also cover how it parses them.
const isFlagged = (overrides: Record<string, unknown>, route: { chainId?: number; address?: string } = {}): boolean =>
  isUnendorsedVault({
    chainId: 1,
    address: ADDRESS,
    ...route,
    snapshot: kongVaultSnapshotSchema.parse({ address: ADDRESS, chainId: 1, origin: 'yearn', ...overrides })
  })

const ENDORSED_V2 = {
  apiVersion: '0.4.3',
  governance: YEARN_GOVERNANCE,
  registry: OLD_REGISTRY,
  inceptTime: '1635529757',
  meta: CMS_META
}
const ENDORSED_V3 = { apiVersion: '3.0.4', governance: null, meta: CMS_META }

describe('isUnendorsedVault', () => {
  it('flags a yearn-origin vault without CMS data', () => {
    const snapshot = {
      ...ENDORSED_V2,
      governance: OTHER_GOVERNANCE,
      inceptTime: '1796315495',
      inclusion: {},
      meta: { type: null, kind: null, category: null, inclusion: {} }
    }
    expect(isFlagged(snapshot)).toBe(true)
    expect(isFlagged({ ...snapshot, meta: undefined })).toBe(true)
  })

  it('flags a classified v2 vault by governance and by registry date independently', () => {
    expect(isFlagged({ ...ENDORSED_V2, governance: OTHER_GOVERNANCE, registry: CURRENT_REGISTRY })).toBe(true)
    expect(isFlagged({ ...ENDORSED_V2, inceptTime: '1796315495' })).toBe(true)
  })

  it('applies the old registry cutoff from 2023-01-01 UTC, and only to the old registries', () => {
    expect(isFlagged({ ...ENDORSED_V2, inceptTime: 1672531199 })).toBe(false)
    expect(isFlagged({ ...ENDORSED_V2, inceptTime: 1672531200 })).toBe(true)
    expect(isFlagged({ ...ENDORSED_V2, inceptTime: 1672531200, registry: CURRENT_REGISTRY })).toBe(false)
  })

  it('accepts endorsed v2 and v3 vaults', () => {
    expect(isFlagged(ENDORSED_V2)).toBe(false)
    expect(isFlagged({ ...ENDORSED_V2, governance: YEARN_GOVERNANCE.toLowerCase() })).toBe(false)
    expect(isFlagged(ENDORSED_V3)).toBe(false)
    expect(isFlagged({ ...ENDORSED_V3, apiVersion: '~3.0.4' })).toBe(false)
  })

  it('only accepts a governance address on its own chain', () => {
    expect(isFlagged(ENDORSED_V2, { chainId: 10 })).toBe(true)
  })

  it.each(['governance', 'registry', 'inceptTime'])('flags a v2 vault when %s is missing', (field) => {
    expect(isFlagged({ ...ENDORSED_V2, [field]: null })).toBe(true)
    expect(isFlagged({ ...ENDORSED_V2, [field]: undefined })).toBe(true)
  })

  it('treats a vault without an apiVersion as v2', () => {
    expect(isFlagged({ ...ENDORSED_V3, apiVersion: null })).toBe(true)
  })

  it.each(['type', 'kind', 'category'])('flags a vault when %s is missing, not when it is empty', (field) => {
    expect(isFlagged({ ...ENDORSED_V3, meta: { ...CMS_META, [field]: null } })).toBe(true)
    expect(isFlagged({ ...ENDORSED_V3, meta: { ...CMS_META, [field]: undefined } })).toBe(true)
    expect(isFlagged({ ...ENDORSED_V3, meta: { ...CMS_META, [field]: '' } })).toBe(false)
    expect(isFlagged({ ...ENDORSED_V2, meta: { ...CMS_META, [field]: '' } })).toBe(false)
  })

  it('flags non-yearn origins, isYearn: false and a missing snapshot', () => {
    expect(isFlagged({ ...ENDORSED_V3, origin: null })).toBe(true)
    expect(isFlagged({ ...ENDORSED_V3, meta: { ...CMS_META, inclusion: { isYearn: false } } })).toBe(true)
    expect(isUnendorsedVault({ chainId: 1, address: ADDRESS })).toBe(true)
  })

  it.each([YVBTC_UNLOCKED_ADDRESS, YVUSD_UNLOCKED_ADDRESS, YVUSD_LOCKED_ADDRESS])(
    'exempts %s on mainnet only',
    (address) => {
      expect(isFlagged({ origin: null }, { address })).toBe(false)
      expect(isFlagged({ origin: null }, { address, chainId: 10 })).toBe(true)
    }
  )

  it('requires the acknowledgement for Deposit but not for Withdraw', () => {
    const isNonYearnVault = isFlagged({ ...ENDORSED_V2, governance: OTHER_GOVERNANCE })
    const isGated = (action: WidgetActionType): boolean =>
      requiresNonYearnAcknowledgement({ action, isNonYearnVault, hasAcknowledged: false })

    expect(isGated(WidgetActionType.Deposit)).toBe(true)
    expect(isGated(WidgetActionType.Withdraw)).toBe(false)
  })
})
