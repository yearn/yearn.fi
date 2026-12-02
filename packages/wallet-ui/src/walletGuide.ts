import type { TWalletOption } from '@yearn/wallet-ui/wallets'

export const WALLET_GUIDE_ORIGIN = 'https://explorer-api.walletconnect.com'
export type TWalletGuidePlatform = 'ios' | 'android'

const PAGE_SIZE = 20
const BLOCKED_SCHEMES = new Set(['http:', 'javascript:', 'data:', 'file:', 'blob:', 'intent:', 'ftp:', 'about:', 'wc:'])

type TWalletGuideListing = {
  name?: unknown
  image_id?: unknown
  mobile?: { native?: unknown; universal?: unknown }
  app?: { ios?: unknown; android?: unknown }
}

function parseUrl(value: string): URL | undefined {
  try {
    return new URL(value)
  } catch {
    return undefined
  }
}

function getPairingLink(value: unknown): string | undefined {
  if (typeof value !== 'string') return
  const link = value.trim()
  if (!/^[a-z][a-z\d+.-]*:\/\/[^\s\\?#]*$/i.test(link)) return
  const url = parseUrl(link)
  if (!url || BLOCKED_SCHEMES.has(url.protocol) || url.username || url.password || url.port) return
  const base = url.href
  if (base.endsWith('/wc/')) return base.slice(0, -1)
  if (base.endsWith('/wc')) return base
  return base.endsWith('/') ? `${base}wc` : `${base}/wc`
}

function getStoreLink(value: unknown, platform: TWalletGuidePlatform): string | undefined {
  const url = typeof value === 'string' ? parseUrl(value) : undefined
  const store = platform === 'ios' ? 'https://apps.apple.com' : 'https://play.google.com'
  return url?.origin === store && !url.username && !url.password ? url.href : undefined
}

export async function searchWalletGuide({
  projectId,
  chainIds,
  platform,
  search,
  page,
  signal
}: {
  projectId: string
  chainIds: readonly number[]
  platform: TWalletGuidePlatform
  search: string
  page: number
  signal: AbortSignal
}): Promise<{ wallets: TWalletOption[]; nextPage?: number }> {
  const url = new URL('/v3/wallets', WALLET_GUIDE_ORIGIN)
  url.search = new URLSearchParams({
    projectId,
    chains: chainIds.map((id) => `eip155:${id}`).join(','),
    platforms: platform,
    sdks: 'sign_v2',
    search,
    page: String(page),
    entries: String(PAGE_SIZE)
  }).toString()
  const response = await fetch(url, { signal, credentials: 'omit' })
  if (!response.ok) throw new Error('WalletGuide search failed')
  const data = (await response.json()) as {
    listings?: Record<string, TWalletGuideListing | null>
    total?: number
  } | null
  if (!data?.listings || typeof data.listings !== 'object' || Array.isArray(data.listings)) {
    throw new Error('Invalid WalletGuide response')
  }

  const listings = Object.entries(data.listings)
  const wallets = listings.flatMap(([id, listing]): TWalletOption[] => {
    const name = typeof listing?.name === 'string' ? listing.name.trim() : ''
    const mobileLink = getPairingLink(listing?.mobile?.native) ?? getPairingLink(listing?.mobile?.universal)
    if (!name || !mobileLink) return []
    const imageId = listing?.image_id
    const icon =
      typeof imageId === 'string' && /^[a-f\d-]{36}$/i.test(imageId)
        ? `${WALLET_GUIDE_ORIGIN}/v3/logo/sm/${imageId}?${new URLSearchParams({ projectId })}`
        : undefined
    const downloadUrl = getStoreLink(listing?.app?.[platform], platform)
    return [{ id: `walletguide:${id}`, name, mobileLink, icon, downloadUrl }]
  })
  const hasMore = typeof data.total === 'number' ? page * PAGE_SIZE < data.total : listings.length === PAGE_SIZE
  return { wallets, nextPage: hasMore ? page + 1 : undefined }
}
