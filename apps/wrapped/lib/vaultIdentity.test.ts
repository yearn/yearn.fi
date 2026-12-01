import { isRelationshipVaultVisible, vaultIdentity, YEARN_ASSETS } from '@wrapped/lib/vaultIdentity'
import { describe, expect, it } from 'vitest'

const vault = { chainId: 1, address: '0x1111111111111111111111111111111111111111', label: 'USDC' }
const snapshot = {
  chainId: 1,
  address: vault.address,
  name: 'Curve USDC Factory yVault',
  asset: { address: '0x2222222222222222222222222222222222222222', symbol: 'USDC' }
}
describe('main-list vault identities', () => {
  it('uses vault names rather than symbols, with the same list-name cleanup', () => {
    const result = vaultIdentity(vault, snapshot)
    expect(result.name).toBe('USDC LP')
    expect(result.logo).toBe(`${YEARN_ASSETS}/tokens/1/${snapshot.asset.address}/logo-128.png`)
  })
  it('uses metadata token overrides like the main list', () => {
    const result = vaultIdentity(vault, {
      ...snapshot,
      meta: { token: { address: vault.address, symbol: 'OVERRIDE' } }
    })
    expect(result.assetSymbol).toBe('OVERRIDE')
    expect(result.logo).toContain(`/tokens/1/${vault.address}/`)
  })
  it('preserves a vault when metadata is missing or mismatched', () => {
    expect(vaultIdentity(vault, null)).toMatchObject({ name: 'USDC', logo: null })
    expect(vaultIdentity(vault, { ...snapshot, chainId: 8453 })).toMatchObject({ name: 'USDC', logo: null })
  })
  it('matches the main list yvUSD artwork', () => {
    expect(vaultIdentity({ ...vault, address: '0xaaafea48472f77563961cdb53291dedfb46f9040' }, null).logo).toBe(
      '/yvusd-128.png'
    )
  })
  it('hides only vanilla mainnet yBOLD from vault relationships', () => {
    const vanilla = { ...vault, address: '0x9F4330700a36B29952869fac9b33f45EEdd8A3d8' }
    expect(isRelationshipVaultVisible(vanilla)).toBe(false)
    expect(isRelationshipVaultVisible({ ...vanilla, chainId: 8453 })).toBe(true)
    expect(isRelationshipVaultVisible(vault)).toBe(true)
  })
  it('labels staked yBOLD with BOLD artwork while preserving its performance lookup address', () => {
    const staked = { ...vault, address: '0x23346B04a7f55b8760E5860AA5A77383D63491cD', label: 'Staked yBOLD' }
    const metadata = { ...snapshot, address: staked.address, name: 'Staked yBOLD' }
    const expected = {
      chainId: 1,
      address: staked.address.toLowerCase(),
      name: 'yBOLD',
      assetSymbol: 'BOLD',
      logo: `${YEARN_ASSETS}/tokens/1/0x6440f144b7e50d6a8439336510312d2f54beb01d/logo-128.png`
    }
    expect(isRelationshipVaultVisible(staked)).toBe(true)
    expect(vaultIdentity(staked, metadata)).toMatchObject(expected)
    expect(vaultIdentity(staked, null)).toMatchObject(expected)
    expect(vaultIdentity(staked, metadata, 'https://assets.example').logo).toBe(
      'https://assets.example/tokens/1/0x6440f144b7e50d6a8439336510312d2f54beb01d/logo-128.png'
    )
    expect(vaultIdentity({ ...staked, chainId: 8453 }, null).name).toBe('Staked yBOLD')
  })
})
