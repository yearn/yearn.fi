import { init, track } from '@plausible-analytics/tracker'

const pages = ['/', '/recap', '/shared'] as const
export type TWrappedPage = (typeof pages)[number]
const state: { page?: TWrappedPage } = {}

export function trackWrappedPage(page: TWrappedPage): void {
  if (typeof window === 'undefined' || state.page === page) return

  const { hostname, origin } = window.location
  const domain = process.env.NEXT_PUBLIC_PLAUSIBLE_DOMAIN?.trim()
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(hostname)
  const captureOnLocalhost = local && process.env.NEXT_PUBLIC_PLAUSIBLE_TRACK_LOCALHOST === 'true'
  if (local && !captureOnLocalhost) return
  if (!local && hostname !== 'wrapped.yearn.fi' && !domain) return

  if (!state.page) {
    init({
      domain: domain || 'yearn.fi',
      captureOnLocalhost,
      autoCapturePageviews: false,
      bindToWindow: false,
      // Plausible reuses this URL and properties for its automatic engagement requests.
      transformRequest({ n, d, u, v }) {
        if (n !== 'pageview' || !pages.some((path) => u === origin + path)) return null
        return { n, d, u, v }
      }
    })
  }
  state.page = page
  track('pageview', { url: origin + page })
}
