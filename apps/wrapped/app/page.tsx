import { WrappedApp } from '@wrapped/components/WrappedApp'
import { shareCopy } from '@wrapped/lib/share'
import { checkedName, publicParams } from '@wrapped/server/share'
import type { Metadata } from 'next'
import { headers } from 'next/headers'
import '@wrapped/app/screen.css'
import '@wrapped/app/story-visuals.css'
import '@wrapped/app/recap.css'

type TProps = { searchParams: Promise<Record<string, string | string[] | undefined>> }
export async function generateMetadata({ searchParams }: TProps): Promise<Metadata> {
  const params = await searchParams,
    raw = new URLSearchParams()
  Object.entries(params).forEach(([k, v]) => {
    if (typeof v === 'string') raw.set(k, v)
    else if (k === 't')
      v?.slice(0, 2).forEach((t) => {
        raw.append(k, t)
      })
  })
  const parsed = publicParams(raw)
  const verified = await checkedName(raw)
  if (verified) {
    parsed.set('ens', '1')
    parsed.set('address', raw.get('address')!)
  }
  const copy = shareCopy(parsed, verified)
  const custom = raw.has('card') && !!copy.range
  const title = custom ? copy.title : 'Yearn Wrapped 2026',
    description = custom ? copy.line : 'Your year in Yearn vaults.'
  const requestHeaders = await headers()
  const host = requestHeaders.get('host') ?? 'localhost:3006'
  const base =
    process.env.NEXT_PUBLIC_APP_URL ||
    (process.env.VERCEL_URL
      ? 'https://' + process.env.VERCEL_URL
      : /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host)
        ? 'http://' + host
        : 'https://yearn.fi')
  const image = new URL('/og', base)
  if (custom) image.search = parsed.toString()
  if (params.demo === '1') image.searchParams.set('demo', '1')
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
