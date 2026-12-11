import { WrappedApp } from '@wrapped/components/WrappedApp'
import { shortAddress } from '@wrapped/lib/cards'
import { genericMetadata } from '@wrapped/lib/shareMetadata'
import { usesStoredRecaps } from '@wrapped/server/storedRecap'
import type { Metadata } from 'next'
import '@wrapped/app/screen.css'
import '@wrapped/app/story-visuals.css'
import '@wrapped/app/share-builder.css'
import '@wrapped/app/shared-profile.css'
import '@wrapped/app/summary-card.css'

type PageProps = { searchParams: Promise<Record<string, string | string[] | undefined>> }

export async function generateMetadata({ searchParams }: PageProps): Promise<Metadata> {
  const { address } = await searchParams
  if (typeof address !== 'string' || !/^0x[a-fA-F0-9]{40}$/.test(address)) return genericMetadata
  const wallet = address.toLowerCase()
  const image = {
    url: `/api/og/${wallet}?v=2`,
    width: 1200,
    height: 630,
    type: 'image/png',
    alt: `Yearn Wrapped overview for ${shortAddress(wallet)}`
  }
  return {
    openGraph: { ...genericMetadata.openGraph, images: [image] },
    twitter: { ...genericMetadata.twitter, images: [image] }
  }
}

export default async function Page({ searchParams }: PageProps) {
  const params = await searchParams
  return (
    <WrappedApp
      address={typeof params.address === 'string' ? params.address : undefined}
      name={typeof params.name === 'string' ? params.name.slice(0, 255) : undefined}
      sharedCardView={params.view === 'card'}
      profileView={params.view === 'true'}
      storedRecaps={usesStoredRecaps()}
    />
  )
}
