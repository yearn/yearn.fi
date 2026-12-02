import type { TCardId } from '@wrapped/lib/cards'
import type { TFormat, TMode } from '@wrapped/lib/share'
import { wrappedSite } from '@wrapped/lib/site'

type TEvent = 'recap_loaded' | 'card_viewed' | 'share_opened' | 'share_action' | 'summary_reached' | 'cta_clicked'
type TProps = {
  card?: TCardId
  action?: string
  mode?: TMode
  format?: TFormat
  kind?: 'wallet' | 'demo' | 'bundle' | 'empty'
  referral?: boolean
  first?: boolean
}
export function track(name: TEvent, props: TProps) {
  const domain = process.env.NEXT_PUBLIC_PLAUSIBLE_DOMAIN
  if (!domain || navigator.doNotTrack === '1') return
  void fetch('https://plausible.io/api/event', {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain' },
    body: JSON.stringify({ name, domain, url: wrappedSite().href, props }),
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    keepalive: true
  }).catch(() => {})
}
