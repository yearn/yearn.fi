import { buildCards, shortAddress } from '@wrapped/lib/cards'
import {
  normalizedShareEnsName,
  returnHeroIds,
  sharedBundleWalletLabel,
  type TRecapShareSelection
} from '@wrapped/lib/recapShare'
import { shareStats } from '@wrapped/lib/shareStats'
import { checkRecapHistory, NoRecapHistory } from '@wrapped/lib/storyData'
import { fetchRecap, loadLiveBundle, RecapError } from '@wrapped/server/recap'
import {
  canSaveSharedRecap,
  checkSharedRecapCreation,
  saveSharedRecap,
  shareWindowSeconds
} from '@wrapped/server/sharedRecap'
import { verifyShareEnsName } from '@wrapped/server/shareIdentity'
import { loadStoredBundle } from '@wrapped/server/storedBundle'
import { loadStoredStory, usesStoredRecaps } from '@wrapped/server/storedRecap'
import { loadVaultIdentities } from '@wrapped/server/vaultIdentities'
import { wrappedBundleRequestSchema } from '@yearn/wrapped-contract'
import { readWrappedRequestJson, wrappedContentLengthExceedsLimit } from '@yearn/wrapped-contract/request-body'

export const runtime = 'nodejs'

const headers = { 'Cache-Control': 'private, no-store' }
const error = (message: string, status: number) => Response.json({ error: message }, { status, headers })
const unavailable = () => error('New short links are temporarily unavailable. Try sharing an image.', 503)

function readSelection(value: unknown): TRecapShareSelection | null {
  if (!value || typeof value !== 'object') return null
  const { wallet, through, persona, hero, stats, identity } = value as Record<string, unknown>
  const bundle = Array.isArray(wallet) ? wrappedBundleRequestSchema.safeParse({ addresses: wallet }) : undefined
  const target = bundle?.success
    ? bundle.data.addresses
    : typeof wallet === 'string' && /^0x[a-fA-F0-9]{40}$/.test(wallet)
      ? wallet.toLowerCase()
      : null
  if (!target || typeof through !== 'string' || !/^2026-\d{2}-\d{2}$/.test(through)) return null
  if (persona !== undefined && (typeof persona !== 'string' || persona.length > 64)) return null
  if (typeof hero !== 'string' || (hero !== 'personality' && !returnHeroIds.includes(hero))) return null
  if (
    !Array.isArray(stats) ||
    stats.length > (hero === 'personality' ? 3 : 2) ||
    !stats.every((id): id is string | null => id === null || (typeof id === 'string' && id.length <= 64 && id !== hero))
  )
    return null
  const occupied = stats.filter((id) => id !== null)
  if (new Set(occupied).size !== occupied.length) return null
  if (identity === 'hidden' || identity === 'address')
    return { wallet: target, through, persona, hero, stats, identity }
  if (Array.isArray(target) || !identity || typeof identity !== 'object' || !('name' in identity)) return null
  const name = normalizedShareEnsName(identity.name)
  if (!name) return null
  return { wallet: target, through, persona, hero, stats, identity: { name } }
}

async function loadShareStory(wallet: TRecapShareSelection['wallet'], request: Request) {
  const stored = usesStoredRecaps()
  if (Array.isArray(wallet)) return (stored ? loadStoredBundle : loadLiveBundle)(wallet, request)
  if (stored) return loadStoredStory(wallet, request)
  const payload = await fetchRecap(wallet, request.signal, undefined, true)
  return { payload, identities: (await loadVaultIdentities(payload.vaults, request.signal)).vaults }
}

export async function POST(request: Request): Promise<Response> {
  if (wrappedContentLengthExceedsLimit(request)) return error('Request body too large.', 413)
  if (!canSaveSharedRecap()) return unavailable()

  try {
    const creation = await checkSharedRecapCreation(request)
    if (creation === 'full') return unavailable()
    if (creation === 'limited') {
      return Response.json(
        { error: 'Too many new links. Wait a minute or share an image.' },
        { status: 429, headers: { ...headers, 'Retry-After': String(shareWindowSeconds) } }
      )
    }
    const body = await readWrappedRequestJson(request)
    if (body.tooLarge) return error('Request body too large.', 413)
    const selection = readSelection(body.value)
    if (!selection) return error('Choose a valid recap card to share.', 400)
    const story = await loadShareStory(selection.wallet, request)
    if (!story) throw new NoRecapHistory()
    const { payload, identities } = story
    checkRecapHistory(payload)
    const staleCard = () => error('Reopen your recap to share the current card.', 409)
    if (payload.period.end !== selection.through) return staleCard()

    const cards = buildCards(
      payload,
      undefined,
      undefined,
      [],
      identities,
      'snapshotStory' in story ? story.snapshotStory : undefined,
      'bundleFacts' in story ? story.bundleFacts : undefined
    )
    const traits = cards.find(({ id }) => id === 'persona')?.personaTraits ?? []
    const persona = selection.persona ? traits.find(({ name }) => name === selection.persona) : traits[0]
    if (selection.persona && !persona) return staleCard()
    const stats = new Map(shareStats(cards, payload, identities).map((stat) => [stat.id, stat]))
    const sideStats = selection.hero !== 'personality'
    const hero = sideStats
      ? stats.get(selection.hero)
      : persona && { id: 'personality', label: persona.line, value: persona.name }
    const selected = selection.stats.map((id) => (id === null ? undefined : stats.get(id)))
    if (!hero || selection.stats.some((id, index) => id !== null && !selected[index])) return staleCard()

    const { identity } = selection
    const walletLabel =
      identity === 'hidden'
        ? undefined
        : identity === 'address'
          ? Array.isArray(selection.wallet)
            ? sharedBundleWalletLabel
            : shortAddress(payload.address)
          : (await verifyShareEnsName(identity.name, payload.address, request.signal))
            ? identity.name
            : null
    if (walletLabel === null)
      return error('That ENS name does not resolve to this wallet. Select Address or Hidden.', 400)
    const result = await saveSharedRecap(
      { year: String(payload.period.year), persona, hero, selected, sideStats, walletLabel },
      request.signal
    )
    return result ? Response.json(result, { status: 201, headers }) : unavailable()
  } catch (cause) {
    if (cause instanceof NoRecapHistory || (cause instanceof RecapError && cause.status === 404)) {
      return error('No Yearn history found for this recap.', 404)
    }
    return error('Could not create a short link. Try again or share an image.', 503)
  }
}
