import type { TShareStat } from '@wrapped/lib/shareStats'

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

export function xShareUrl(link: URL): string {
  const url = new URL('https://x.com/intent/post')
  url.searchParams.set('text', 'My Yearn Wrapped')
  url.searchParams.set('url', link.href)
  return url.href
}
