import type { TShareStat } from '@wrapped/lib/shareStats'
import { bundleShareHash, normalizeSavedWallet } from '@yearn/wallet-ui/portfolioBundles'
import type { TWrapped } from '@yearn/wrapped-contract'
import { getAddress } from 'viem'

const defaultStatIds = ['portfolio-return', 'best-vault-return', 'top-vault-earnings']

export type TShareLayout = {
  statIds: string[]
  identity: boolean
  persona: boolean
}

export function readShareLayout(encoded: string | null, stats: readonly TShareStat[]): TShareLayout {
  const [version, flags = '', ...ids] = (encoded?.length && encoded.length <= 512 ? encoded : '').split('|')
  // Accept the former activity flag on legacy links.
  const valid = version === '1' && /^[ipa]*$/.test(flags)
  const availableIds = stats.map(({ id }) => id)
  const statIds = valid
    ? availableIds.filter((id) => ids.includes(id))
    : [...new Set([...defaultStatIds.filter((id) => availableIds.includes(id)), ...availableIds])].slice(
        0,
        defaultStatIds.length
      )
  return {
    statIds,
    identity: !valid || flags.includes('i'),
    persona: !valid || flags.includes('p')
  }
}

export function writeShareLayout({ statIds, identity, persona }: TShareLayout): string {
  const flags = `${identity ? 'i' : ''}${persona ? 'p' : ''}`
  return ['1', flags, ...statIds].join('|')
}

export function recapHref(
  { address, addresses }: Pick<TWrapped, 'address' | 'addresses'>,
  {
    profile = false,
    demo = false,
    bundleName = 'Wallet bundle'
  }: {
    profile?: boolean
    demo?: boolean
    bundleName?: string
  } = {}
): string {
  const params = new URLSearchParams()
  const wallets = demo ? [] : (addresses?.flatMap((wallet) => normalizeSavedWallet(wallet) ?? []) ?? [])
  if (demo) params.set('demo', '1')
  else if (!wallets.length) params.set('address', getAddress(address))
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
