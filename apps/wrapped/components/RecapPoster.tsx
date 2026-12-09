import type { TCard } from '@wrapped/lib/cards'
import type { TShareStat } from '@wrapped/lib/shareStats'
import Image from 'next/image'

export const defaultRecapHero = 'portfolio-return'
export const defaultRecapStats: readonly string[] = ['best-vault-return', 'vault-earnings', 'vaults-held']
export const recapPosterColumns = 3

const posterLabel = ({ id, label, detail }: TShareStat): string =>
  detail ? `${detail} · ${label}` : id === 'vault-earnings' && label === 'Vault earnings' ? 'earned' : label

export function getRecapPosterStats(options: readonly TShareStat[], ids: readonly string[], max: number): TShareStat[] {
  return ids.flatMap((id) => options.find((stat) => stat.id === id) ?? []).slice(0, max)
}

function PosterStat({
  stat,
  row,
  slot,
  className
}: {
  stat: TShareStat
  row?: 'top' | 'bottom'
  slot?: number
  className?: string
}) {
  const label = posterLabel(stat)
  return (
    <div className={className} data-row={row} data-slot={slot}>
      <dt className={stat.detail ? 'custom-summary-vault-label' : undefined} title={stat.detail ? label : undefined}>
        {label}
      </dt>
      <dd>{stat.value}</dd>
    </div>
  )
}

export function RecapPoster({
  summary,
  format = 'og',
  persona,
  walletLabel,
  hero,
  secondaryPersona,
  selected,
  label = 'Custom summary poster',
  sideStats = false
}: {
  summary: Pick<TCard, 'title' | 'note'>
  format?: 'standard' | 'og'
  persona?: { art: string; line: string }
  walletLabel?: string
  hero?: TShareStat
  secondaryPersona?: TShareStat
  selected: readonly (TShareStat | undefined)[]
  label?: string
  sideStats?: boolean
}) {
  const rows = [selected.slice(recapPosterColumns), selected.slice(0, recapPosterColumns)]
  const hasStats = selected.some(Boolean)
  const personalityStat = secondaryPersona && { ...secondaryPersona, label: persona?.line ?? secondaryPersona.label }
  return (
    <div
      className="custom-summary-poster"
      data-format={format}
      data-layout={sideStats ? 'side-stats' : undefined}
      role="region"
      aria-label={label}
    >
      <Image
        className="custom-summary-art"
        src={persona?.art ?? '/summary-orbits.svg'}
        alt=""
        width={persona ? 1200 : 800}
        height={persona ? 1500 : 600}
        unoptimized
      />
      <header className="custom-summary-header">
        <h2>
          {summary.title} {summary.note}
        </h2>
        {walletLabel && <p className="custom-summary-wallet">{walletLabel}</p>}
        {sideStats && personalityStat && (
          <dl className="custom-summary-stats custom-summary-personality-row" aria-label="Vault personality">
            <PosterStat stat={personalityStat} className="custom-summary-personality" />
          </dl>
        )}
      </header>
      {!sideStats && (personalityStat || hasStats) && (
        <dl className="custom-summary-stats" aria-label="Secondary stats">
          {personalityStat && <PosterStat stat={personalityStat} className="custom-summary-personality" />}
          {rows.map((row, index) =>
            row.map(
              (stat, slot) =>
                stat && <PosterStat key={stat.id} stat={stat} slot={slot + 1} row={index === 0 ? 'top' : 'bottom'} />
            )
          )}
        </dl>
      )}
      {hero && (
        <dl className="custom-summary-hero" data-hero={hero.id}>
          <dt>{hero.id === 'personality' && persona ? persona.line : posterLabel(hero)}</dt>
          <dd>{hero.value}</dd>
        </dl>
      )}
      {sideStats && hasStats && (
        <dl className="custom-summary-stats custom-summary-side-stats" aria-label="Secondary stats">
          {selected.map((stat, slot) => stat && <PosterStat key={stat.id} stat={stat} slot={slot + 1} />)}
        </dl>
      )}
    </div>
  )
}
