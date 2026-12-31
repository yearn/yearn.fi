export type TPointsProgram = {
  chainId: number
  address: string
  /** Short chip text, e.g. "1x Osero Drops" */
  label: string
  description: string
  url: string
}

function oseroDrops(address: string, multiplier: number): TPointsProgram {
  return {
    chainId: 1,
    address: address.toLowerCase(),
    label: `${multiplier}x Osero Drops`,
    description: `Deposits in this vault earn Osero Drops at a ${multiplier}x rate. Drops are points issued and tracked by Osero, not Yearn, and are not included in the APY.`,
    url: 'https://www.osero.com/app/drops'
  }
}

const POINTS_PROGRAMS: TPointsProgram[] = [
  oseroDrops('0x182863131F9a4630fF9E27830d945B1413e347E8', 1), // USDS-1 yVault
  oseroDrops('0x3F21eef29B4330F400b264a26772cd0B6C495835', 3) // Flex Osero sUSDS yVault
]

export function getPointsPrograms(chainId: number, address: string): TPointsProgram[] {
  const normalized = address.toLowerCase()
  return POINTS_PROGRAMS.filter((program) => program.chainId === chainId && program.address === normalized)
}
