import { WrappedHeader } from '@wrapped/components/WrappedHeader'
import type { ReactNode } from 'react'

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <div className="wrapped-shell">
      <WrappedHeader />
      {children}
    </div>
  )
}
