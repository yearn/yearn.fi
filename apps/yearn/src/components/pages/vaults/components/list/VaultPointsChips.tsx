import { getPointsPrograms, type TPointsProgram } from '@pages/vaults/constants/pointsPrograms'
import type { ReactElement } from 'react'
import { VaultsListChip } from './VaultsListChip'

function PointsTooltip({ program }: { program: TPointsProgram }): ReactElement {
  return (
    <div
      className={
        'max-w-[220px] rounded-lg border border-border bg-surface-secondary px-3 py-2 text-xs text-text-primary shadow-md'
      }
    >
      <p className={'font-semibold'}>{program.label}</p>
      <p className={'text-text-secondary'}>{program.description}</p>
      <a href={program.url} target={'_blank'} rel={'noopener noreferrer'} className={'mt-1 inline-block underline'}>
        {'View your points'}
      </a>
    </div>
  )
}

type TVaultPointsChipsProps = {
  chainId: number
  address: string
  /** Leave off where the chip already sits inside a link, such as a vault list row. */
  withLink?: boolean
  onHoverChange?: (isHovering: boolean) => void
}

export function VaultPointsChips({
  chainId,
  address,
  withLink = false,
  onHoverChange
}: TVaultPointsChipsProps): ReactElement {
  return (
    <>
      {getPointsPrograms(chainId, address).map((program) => (
        <VaultsListChip
          key={program.label}
          label={program.label}
          tooltip={withLink ? <PointsTooltip program={program} /> : undefined}
          tooltipDescription={program.description}
          toggleTooltipOnClick={withLink}
          onHoverChange={onHoverChange}
        />
      ))}
    </>
  )
}
