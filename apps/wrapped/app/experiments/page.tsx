import { ScreenGallery } from '@wrapped/components/ScreenGallery'
import '@wrapped/app/experiments/screen.css'
import '@wrapped/app/experiments/sankey.css'

export default async function Page({
  searchParams
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const params = await searchParams
  const address =
    typeof params.address === 'string' && /^0x[a-fA-F0-9]{40}$/.test(params.address) ? params.address : undefined
  return <ScreenGallery address={address} initialView={typeof params.view === 'string' ? params.view : undefined} />
}
