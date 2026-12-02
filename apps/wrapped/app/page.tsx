import { WrappedApp } from '@wrapped/components/WrappedApp'
import { wrappedSite } from '@wrapped/lib/site'
import { readPreview } from '@wrapped/server/signedShares'
import type { Metadata } from 'next'
import '@wrapped/app/screen.css'
import '@wrapped/app/story-visuals.css'
import '@wrapped/app/recap.css'

type TProps = { searchParams: Promise<Record<string, string | string[] | undefined>> }
export async function generateMetadata({ searchParams }: TProps): Promise<Metadata> {
  const params = await searchParams,
    raw = new URLSearchParams()
  Object.entries(params).forEach(([k, v]) => {
    if (typeof v === 'string') raw.set(k, v)
    else
      v?.forEach((value) => {
        raw.append(k, value)
      })
  })
  const preview = await readPreview(raw)
  const title = preview?.copy.title ?? 'Yearn Wrapped 2026'
  const description = preview?.copy.line ?? 'Your year in Yearn vaults.'
  const image = new URL('og', wrappedSite())
  if (preview) image.search = raw.toString()
  return {
    title,
    description,
    openGraph: {
      title,
      description,
      type: 'website',
      images: [{ url: image.href, width: 1200, height: 630, alt: title }]
    },
    twitter: { card: 'summary_large_image', title, description, images: [image.href] }
  }
}
export default async function Page({ searchParams }: TProps) {
  const params = await searchParams
  return (
    <WrappedApp
      address={typeof params.address === 'string' ? params.address : undefined}
      initialCard={typeof params.card === 'string' ? params.card : undefined}
      isDemo={params.demo === '1'}
    />
  )
}
