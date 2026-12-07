import type { TCard } from '@wrapped/lib/cards'

const escapeText = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')

export function summaryPosterSvg(card: TCard, isDemo: boolean, format: 'slide' | 'og' = 'slide'): string {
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
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="${height}" viewBox="0 0 ${width} 600">
    <rect width="${width}" height="600" fill="#0657f9"/>
    <g transform="translate(${width - 51} 120) rotate(-34)" stroke="white" fill="none" opacity=".22">
      <ellipse rx="220" ry="80"/><ellipse rx="255" ry="109"/><ellipse rx="290" ry="138"/>
      <circle cx="-220" cy="0" r="8" fill="white"/>
    </g>
    <g fill="white" font-family="Arial, Helvetica, sans-serif">
      <text x="45" y="72" font-size="36" font-weight="700" letter-spacing="-2">${escapeText(card.title)}</text>
      <text x="${width - 45}" y="70" text-anchor="end" font-size="22">${isDemo ? 'Demo · ' : ''}${escapeText(card.note)}</text>
      <text x="40" y="327" font-size="${Math.min(124, 1080 / card.value.length)}" font-weight="700" letter-spacing="-.055em">${escapeText(card.value)}</text>
      <text x="46" y="373" font-size="32">${escapeText(card.line)}</text>
      ${facts ? `<path d="M45 451H${width - 45}" stroke="white" opacity=".45"/>` : ''}${facts}
    </g>
  </svg>`
}

export function summaryPoster(card: TCard, isDemo: boolean): string {
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(summaryPosterSvg(card, isDemo))
}
