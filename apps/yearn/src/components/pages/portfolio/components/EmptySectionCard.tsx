import { Button } from '@shared/components/Button'
import { EmptyState } from '@shared/components/EmptyState'
import Link from 'next/link'
import type { ReactElement, ReactNode } from 'react'

type TEmptySectionCardProps = {
  title: string
  description?: string
  ctaLabel: string
  ctaClassName?: string
  secondaryAction?: ReactNode
} & ({ onClick: () => void; href?: never } | { href: string; onClick?: never })

export function EmptySectionCard({
  title,
  description,
  ctaLabel,
  ctaClassName,
  secondaryAction,
  onClick,
  href
}: TEmptySectionCardProps): ReactElement {
  const actionButton = href ? (
    <Link href={href} className={ctaClassName ?? 'yearn--button min-h-[44px] px-6'} data-variant="filled">
      {ctaLabel}
    </Link>
  ) : (
    <Button
      data-wallet-entry="portfolio"
      onClick={onClick}
      variant="filled"
      className={ctaClassName ?? 'min-h-[44px] px-6'}
    >
      {ctaLabel}
    </Button>
  )
  const action = secondaryAction ? (
    <div className="flex flex-wrap items-center justify-center gap-2">
      {actionButton}
      {secondaryAction}
    </div>
  ) : (
    actionButton
  )

  return <EmptyState title={title} description={description} action={action} />
}
