import { bundleShareHash, normalizeSavedWallet } from '@yearn/wallet-ui/portfolioBundles'
import type { TWrapped } from '@yearn/wrapped-contract'
import { getAddress } from 'viem'

export function recapHref(
  { address, addresses }: Pick<TWrapped, 'address' | 'addresses'>,
  {
    profile = false,
    bundleName = 'Wallet bundle'
  }: {
    profile?: boolean
    bundleName?: string
  } = {}
): string {
  const params = new URLSearchParams()
  const wallets = addresses?.flatMap((wallet) => normalizeSavedWallet(wallet) ?? []) ?? []
  if (!wallets.length) params.set('address', getAddress(address))
  if (profile) params.set('view', 'true')
  const query = params.size ? `?${params}` : ''
  const hash = wallets.length ? `#${bundleShareHash({ name: bundleName, wallets })}` : ''
  return `/${query}${hash}`
}

export function xShareUrl(link: URL): string {
  const url = new URL('https://x.com/intent/post')
  url.searchParams.set('text', 'My Yearn Wrapped')
  url.searchParams.set('url', link.href)
  return url.href
}
