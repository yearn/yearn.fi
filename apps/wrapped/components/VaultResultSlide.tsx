import { PerformanceTimeline } from '@wrapped/components/PerformanceTimeline'
import { VaultAssetLogo } from '@wrapped/components/VaultAssetLogo'
import type { TCard } from '@wrapped/lib/cards'
import type { TStoryVaultData } from '@wrapped/lib/storyData'
import { vaultIdentity } from '@wrapped/lib/vaultIdentity'
export function VaultResultSlide({ card, vaultData }: { card: TCard; vaultData?: TStoryVaultData }) {
  const result = card.resultVault
  if (!result) return null
  const vault =
    vaultData?.identities.find(
      (v) => v.chainId === result.chainId && v.address.toLowerCase() === result.address.toLowerCase()
    ) ?? vaultIdentity(result, null)
  return (
    <div className="mvp-visual">
      <VaultAssetLogo vault={vault} images={vaultData?.images} />
      {card.chart && card.chart.filter((p) => p.value !== null).length > 1 && (
        <PerformanceTimeline
          points={card.chart}
          unit={'usd' in result ? 'usd' : 'index'}
          vaultMetric={'usd' in result ? 'earnings' : 'pps'}
        />
      )}
    </div>
  )
}
