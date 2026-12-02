import { asCard } from '@wrapped/lib/share'
import { addressForSubject } from '@wrapped/server/share'
export async function GET(request: Request, { params }: { params: Promise<{ slug: string[] }> }) {
  const { slug } = await params
  if (slug.length !== 2 || !slug[0] || slug[0].length > 200) return new Response('Unknown share link', { status: 404 })
  const address = await addressForSubject(slug[0]).catch(() => undefined)
  if (!address)
    return new Response(address === null ? 'Wallet not found' : 'ENS is temporarily unavailable', {
      status: address === null ? 404 : 503
    })
  const source = new URL(request.url),
    target = new URL('/', source.origin)
  target.search = source.search
  const reserved = ['address', 'card', 'demo']
  if (slug[1] !== asCard(slug[1]!) || reserved.some((k) => source.searchParams.has(k)))
    target.searchParams.delete('sig')
  reserved.forEach((k) => {
    target.searchParams.delete(k)
  })
  target.searchParams.set('address', address)
  target.searchParams.set('card', asCard(slug[1]!))
  if (source.searchParams.get('ens') === '1' || slug[0].includes('.')) target.searchParams.set('ens', '1')
  return Response.redirect(target, 307)
}
