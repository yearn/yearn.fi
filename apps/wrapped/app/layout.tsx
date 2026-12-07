import { Providers } from '@wrapped/app/providers'
import { genericMetadata } from '@wrapped/lib/shareMetadata'
import '@wrapped/app/globals.css'

export const metadata = genericMetadata

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-theme="light">
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  )
}
