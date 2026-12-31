import { getPointsPrograms } from '@pages/vaults/constants/pointsPrograms'
import { describe, expect, it } from 'vitest'

const YVUSDS_1 = '0x182863131F9a4630fF9E27830d945B1413e347E8'

describe('getPointsPrograms', () => {
  it('matches the USDS vault whatever the address casing', () => {
    expect(getPointsPrograms(1, YVUSDS_1).map((program) => program.label)).toEqual(['1x Osero Drops'])
    expect(getPointsPrograms(1, YVUSDS_1.toLowerCase())).toHaveLength(1)
  })

  it('shows the 3x rate on the Flex Osero sUSDS vault', () => {
    expect(getPointsPrograms(1, '0x3F21eef29B4330F400b264a26772cd0B6C495835').map((program) => program.label)).toEqual([
      '3x Osero Drops'
    ])
  })

  it('returns nothing for the same address on another chain or for other vaults', () => {
    expect(getPointsPrograms(8453, YVUSDS_1)).toEqual([])
    expect(getPointsPrograms(1, '0xc9f01b5c6048B064E6d925d1c2d7206d4fEeF8a3')).toEqual([])
  })
})
