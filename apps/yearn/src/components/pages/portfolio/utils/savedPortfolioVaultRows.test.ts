import { buildPortfolioVaultLookup } from '@pages/portfolio/hooks/usePortfolioModel.helpers'
import { getSavedPortfolioVaultRows } from '@pages/portfolio/utils/savedPortfolioVaultRows'
import type { TKongVaultInput } from '@pages/vaults/domain/kongVaultSelectors'
import { YBOLD_STAKING_ADDRESS, YBOLD_VAULT_ADDRESS } from '@pages/vaults/domain/normalizeVault'
import { YVUSD_LOCKED_ADDRESS, YVUSD_UNLOCKED_ADDRESS } from '@pages/vaults/utils/yvUsd'
import { toAddress } from '@shared/utils'
import { describe, expect, it } from 'vitest'

const first = '0x1111111111111111111111111111111111111111'
const second = '0x2222222222222222222222222222222222222222'
const parent = '0x3333333333333333333333333333333333333333'
const receipt = '0x4444444444444444444444444444444444444444'
const yvUsdVault = { chainId: 1, address: YVUSD_UNLOCKED_ADDRESS, name: 'yvUSD' } as unknown as TKongVaultInput
const options = {
  yvUsdVault,
  yvUsdCurrentApys: { unlocked: 0.04, locked: 0.1 },
  yvUsdHistoricalApys: { unlocked: 0.03, locked: 0.08 },
  vaultLookup: buildPortfolioVaultLookup({}),
  showHiddenVaults: false,
  shouldHideDust: true
}

function holding(vaultAddress: string, value: number | null, address = first, chainId = 1) {
  return {
    chainId,
    vaultAddress: vaultAddress.toLowerCase(),
    shares: 1n,
    decimals: 18,
    value,
    wallets: [{ address, value }]
  }
}

describe('watched portfolio vault rows', () => {
  it('blends locked and unlocked yvUSD into one row even when held in different wallets', () => {
    const [row, ...others] = getSavedPortfolioVaultRows({
      ...options,
      positions: [holding(YVUSD_LOCKED_ADDRESS, 800, second), holding(YVUSD_UNLOCKED_ADDRESS, 200)]
    })

    expect(others).toHaveLength(0)
    expect(row.vault).toBe(yvUsdVault)
    expect(row.position).toMatchObject({ vaultAddress: YVUSD_UNLOCKED_ADDRESS, value: 1_000, shares: undefined })
    expect(row.position.wallets).toEqual([
      { address: second, value: 800 },
      { address: first, value: 200 }
    ])
    expect(row.yvUsdPositionApy?.blendedApy).toBeCloseTo(0.088)
    expect(row.yvUsdHistoricalApy).toBeCloseTo(0.07)
  })

  it('uses the yvUSD row and the locked rate for a locked-only wallet', () => {
    const [row] = getSavedPortfolioVaultRows({ ...options, positions: [holding(YVUSD_LOCKED_ADDRESS, 800)] })
    expect(row.vault).toBe(yvUsdVault)
    expect(row.yvUsdPositionApy).toMatchObject({ blendedApy: 0.1, locked: { weight: 1 } })
  })

  it('keeps the blended APY unavailable if a held variant cannot be valued', () => {
    const [row] = getSavedPortfolioVaultRows({
      ...options,
      positions: [holding(YVUSD_LOCKED_ADDRESS, null), holding(YVUSD_UNLOCKED_ADDRESS, 200)]
    })

    expect(row.yvUsdPositionApy).toMatchObject({ blendedApy: null, hasIncompleteValue: true })
    expect(row.position.value).toBeNull()
    expect(row.position.wallets).toEqual([{ address: first, value: null }])
  })

  it('groups yBOLD and ordinary staking receipts under their parent on the same chain', () => {
    const yBoldVault = { chainId: 1, address: toAddress(YBOLD_VAULT_ADDRESS) } as unknown as TKongVaultInput
    const parentVault = { chainId: 1, address: parent, staking: { address: receipt } } as unknown as TKongVaultInput
    const vaultLookup = buildPortfolioVaultLookup({
      [receipt]: { chainId: 1, address: receipt } as unknown as TKongVaultInput,
      [parent]: parentVault,
      [yBoldVault.address]: yBoldVault
    })
    const rows = getSavedPortfolioVaultRows({
      ...options,
      vaultLookup,
      positions: [
        holding(YBOLD_VAULT_ADDRESS, 20),
        holding(YBOLD_STAKING_ADDRESS, 30),
        holding(parent, 5),
        holding(receipt, 10),
        holding(receipt, 1, first, 10)
      ]
    })

    expect(rows.map(({ position, vault }) => [position.value, vault])).toEqual([
      [50, yBoldVault],
      [15, parentVault],
      [1, undefined]
    ])
    expect(rows[0].position.wallets).toEqual([{ address: first, value: 50 }])
  })

  it('applies visibility and dust settings after grouping', () => {
    const hidden = { chainId: 1, address: parent, isHidden: true } as unknown as TKongVaultInput
    const args = {
      ...options,
      vaultLookup: buildPortfolioVaultLookup({ [parent]: hidden }),
      positions: [holding(YVUSD_LOCKED_ADDRESS, 0.006), holding(YVUSD_UNLOCKED_ADDRESS, 0.006), holding(parent, 5)]
    }
    expect(getSavedPortfolioVaultRows(args)).toHaveLength(1)
    expect(getSavedPortfolioVaultRows({ ...args, showHiddenVaults: true })).toHaveLength(2)
  })
})
