import type { TCard } from '@wrapped/lib/cards'

const escapeText = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')

export async function fetchSummaryArtwork(path: string, signal?: AbortSignal): Promise<string> {
  const response = await fetch(path, { signal })
  if (!response.ok) throw new Error('Could not load primary trait artwork')
  return response.text()
}

export function summaryPosterSvg(
  card: TCard,
  format: 'slide' | 'og' | 'mobile' = 'slide',
  artwork?: string,
  walletLabel?: string
): string {
  const height = format === 'og' ? 630 : 900
  const width = (1200 * 600) / height
  const cellWidth = (width - 90) / Math.max(card.facts.length, 1)
  const facts = card.facts
    .map(({ label, value }, index) => {
      const x = 45 + index * cellWidth
      const size = Math.min(48, (cellWidth * 1.6) / value.length)
      return `<text x="${x}" y="518" font-size="${size}" font-weight="700">${escapeText(value)}</text>
      <text x="${x}" y="550" font-size="20">${escapeText(label)}</text>`
    })
    .join('')
  const mobile = format === 'mobile'
  const frame = mobile ? '' : `width="1200" height="${height}" viewBox="0 0 ${width} 600"`
  const region = (align: string, content: string) =>
    mobile
      ? `<svg width="100%" height="100%" viewBox="0 0 ${width} 600" preserveAspectRatio="xMid${align} meet">${content}</svg>`
      : content
  // Extend the art viewport to the left so its height controls the scale, even on tall mobile cards.
  const traitArt =
    artwork?.replace(
      /^<svg\b[^>]*>/,
      '<svg x="-100%" y="0" width="200%" height="100%" viewBox="0 0 1200 1500" preserveAspectRatio="xMaxYMin meet" fill="black">'
    ) ?? ''
  return `<svg xmlns="http://www.w3.org/2000/svg" ${frame} fill="white" font-family="Arial, Helvetica, sans-serif">
    <rect width="100%" height="100%" fill="#0657F9"/>
    ${traitArt}
    ${region(
      'YMin',
      `<text x="45" y="72" font-size="36" font-weight="700" letter-spacing="-2">${escapeText(card.title)}</text>
      ${format === 'og' && walletLabel ? `<text x="45" y="119" font-size="26" fill-opacity=".88">${escapeText(walletLabel)}</text>` : ''}
      <text x="${width - 45}" y="70" text-anchor="end" font-size="22"
        paint-order="stroke" stroke="#0657F9" stroke-width="3" stroke-linejoin="round">${escapeText(card.note)}</text>`
    )}
    ${region(
      'YMid',
      `<text x="40" y="327" font-size="${Math.min(124, 1080 / card.value.length)}" font-weight="700" letter-spacing="-.055em"
        paint-order="stroke" stroke="#0657F9" stroke-width="5" stroke-linejoin="round">${escapeText(card.value)}</text>
      <text x="46" y="373" font-size="32">${escapeText(card.line)}</text>`
    )}
    ${region('YMax', `${facts ? `<path d="M45 451H${width - 45}" stroke="white" opacity=".45"/>` : ''}${facts}`)}
  </svg>`
}

export function summaryPoster(card: TCard, format: 'slide' | 'mobile' = 'slide', artwork?: string): string {
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(summaryPosterSvg(card, format, artwork))
}
