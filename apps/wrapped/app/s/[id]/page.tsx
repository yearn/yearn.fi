import { SharedRecapPage } from '@wrapped/components/SharedProfile'
import { genericMetadata } from '@wrapped/lib/shareMetadata'
import { loadSharedRecap } from '@wrapped/server/sharedRecap'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import '@wrapped/app/shared-profile.css'
import '@wrapped/app/summary-card.css'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type TSharePageProps = { params: Promise<{ id: string }> }

export async function generateMetadata({ params }: TSharePageProps): Promise<Metadata> {
  const { id } = await params
  return { openGraph: { ...genericMetadata.openGraph, url: '/s/' + encodeURIComponent(id) } }
}

export default async function Page({ params }: TSharePageProps) {
  const { id } = await params
  const card = await loadSharedRecap(id).catch(() => undefined)
  if (card === undefined) {
    return <SharedRecapPage card={null} message="This recap card is temporarily unavailable. Please try again." />
  }
  if (!card) notFound()
  return <SharedRecapPage card={card} />
}
