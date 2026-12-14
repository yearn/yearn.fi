export function xShareUrl(link: URL): string {
  const url = new URL('https://x.com/intent/post')
  url.searchParams.set('text', 'My @yearnfi Wrapped')
  url.searchParams.set('url', link.href)
  return url.href
}
