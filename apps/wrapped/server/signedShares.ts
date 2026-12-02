import { createHmac, timingSafeEqual } from 'node:crypto'
import type { TDeck } from '@wrapped/lib/cards'
import { modes, shareCopy, shareParams, type TMode, type TSignedShares } from '@wrapped/lib/share'
import { checkedName } from '@wrapped/server/share'

function signingKey() {
  const key = process.env.WRAPPED_SHARE_SECRET
  return key && key.length >= 32 ? key : undefined
}
function digest(key: string, subject: string, fields: URLSearchParams) {
  const sorted = new URLSearchParams(fields)
  sorted.sort()
  return createHmac('sha256', key)
    .update(JSON.stringify(['wrapped-2026/v1', subject, sorted.toString()]))
    .digest()
}
export function signDeck(subject: string, deck: TDeck): TSignedShares {
  const key = signingKey()
  if (!key) return {}
  return Object.fromEntries(
    deck.cards.map((card) => [
      card.id,
      Object.fromEntries(
        (Object.keys(modes) as TMode[]).map((mode) => {
          const fields = shareParams(card, deck, mode)
          fields.set('sig', digest(key, subject.toLowerCase(), fields).toString('base64url'))
          return [mode, fields.toString()]
        })
      )
    ])
  )
}
export function verifiedFields(raw: URLSearchParams) {
  const key = signingKey(),
    sig = raw.get('sig')
  if (!key || sig?.length !== 43 || !/^[A-Za-z0-9_-]+$/.test(sig) || raw.toString().length > 4096) return null
  if (['sig', 'demo', 'address', 'ens', 'card', 'm'].some((k) => raw.getAll(k).length > 1)) return null
  const demo = raw.get('demo') === '1' && !raw.has('address')
  const address = raw.get('address')?.toLowerCase()
  if (!demo && (raw.has('demo') || !address || !/^0x[\da-f]{40}$/.test(address))) return null
  const subject = demo ? 'demo' : address!

  const fields = new URLSearchParams(raw)
  for (const key of ['sig', 'demo', 'address', 'ens']) fields.delete(key)
  return timingSafeEqual(Buffer.from(digest(key, subject, fields).toString('base64url')), Buffer.from(sig))
    ? fields
    : null
}
export async function readPreview(raw: URLSearchParams) {
  const fields = verifiedFields(raw)
  if (!fields) return null
  const name = await checkedName(raw)
  return { copy: shareCopy(fields, name), name, isDemo: raw.get('demo') === '1' }
}
