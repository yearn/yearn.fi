'use client'

import { type TWrappedPage, trackWrappedPage } from '@wrapped/lib/analytics'
import { useEffect } from 'react'

export function WrappedPageview({ page }: { page: TWrappedPage }) {
  // Start Plausible's engagement timer only when the screen becomes visible.
  useEffect(() => {
    const record = () => {
      try {
        trackWrappedPage(page)
      } catch {
        // A blocked or unsupported tracker must never interrupt the recap.
      }
    }
    if (document.visibilityState === 'visible') return record()
    document.addEventListener('visibilitychange', record, { once: true })
    return () => document.removeEventListener('visibilitychange', record)
  }, [page])

  return null
}
