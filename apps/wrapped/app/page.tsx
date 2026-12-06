import { WrappedApp } from '@wrapped/components/WrappedApp'
import '@wrapped/app/experiments/screen.css'
import '@wrapped/app/story-visuals.css'

export default async function Page({
  searchParams
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const params = await searchParams
  return (
    <WrappedApp
      address={typeof params.address === 'string' ? params.address : undefined}
      name={typeof params.name === 'string' ? params.name.slice(0, 255) : undefined}
      isDemo={params.demo === '1'}
    />
  )
}
