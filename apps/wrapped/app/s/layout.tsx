import { WrappedHeader } from '@wrapped/components/WrappedHeader'
import { WrappedPageview } from '@wrapped/components/WrappedPageview'
import type { ReactNode } from 'react'

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <div className="wrapped-shell">
      <WrappedPageview page="/shared" />
      <WrappedHeader />
      {children}
    </div>
  )
}
