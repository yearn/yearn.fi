export function wrappedSite(): URL {
  const configured =
    process.env.NEXT_PUBLIC_APP_URL ||
    (process.env.VERCEL_PROJECT_PRODUCTION_URL
      ? 'https://' + process.env.VERCEL_PROJECT_PRODUCTION_URL
      : 'http://localhost:3006')
  const url = new URL(configured)
  if (
    url.pathname !== '/' ||
    url.search ||
    url.hash ||
    url.username ||
    url.password ||
    !['https:', 'http:'].includes(url.protocol)
  )
    throw new Error('NEXT_PUBLIC_APP_URL must be the origin of the standalone Wrapped app.')
  return url
}
export const wrappedFooter = () => wrappedSite().host + ' · 2026'
