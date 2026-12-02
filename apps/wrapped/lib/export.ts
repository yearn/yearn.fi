import type { TCard, TDeck } from '@wrapped/lib/cards'
import { monthName } from '@wrapped/lib/monthlyActivity'
import { timelineGeometry } from '@wrapped/lib/performanceTimeline'
import { personaArt } from '@wrapped/lib/persona'
import { contributionArea } from '@wrapped/lib/portfolioBreakdown'
import { safeVaultLabel, type TFormat, type TShareCopy } from '@wrapped/lib/share'
import { wrappedFooter } from '@wrapped/lib/site'
import type { TWrapped } from '@yearn/wrapped-contract'

function lines(ctx: CanvasRenderingContext2D, text: string, width: number) {
  return text.split(/\s+/).reduce<string[]>(
    (acc, word) => {
      const last = acc.at(-1) ?? ''
      if (last && ctx.measureText(last + ' ' + word).width > width) acc.push(word)
      else acc[acc.length - 1] = [last, word].filter(Boolean).join(' ')
      return acc
    },
    ['']
  )
}
async function picture(src: string) {
  const image = new Image()
  image.src = src
  await image.decode()
  return image
}
export async function renderCard(
  copy: TShareCopy,
  card: TCard,
  deck: TDeck,
  format: TFormat,
  dark: boolean,
  byVault: boolean,
  options: {
    vaults?: TWrapped['vaults']
    ens?: string
    demo?: boolean
    months?: Array<{ month: string; count: number }>
  } = {}
): Promise<Blob> {
  await Promise.all([document.fonts.load('700 64px Aeonik'), document.fonts.load('400 32px Aeonik')])
  const canvas = document.createElement('canvas')
  canvas.width = format === 'story' ? 1080 : 1200
  canvas.height = format === 'story' ? 1920 : 1200
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('PNG export is unavailable.')
  const { width: w, height: h } = canvas,
    pad = 76,
    inner = w - 2 * pad
  const ink = dark ? '#f6f8ff' : '#152139',
    accent = dark ? '#84aaff' : '#1559ee',
    muted = dark ? '#bdc8dc' : '#4f6079'
  ctx.fillStyle = dark ? '#111b31' : '#eef3fc'
  ctx.fillRect(0, 0, w, h)
  ctx.fillStyle = accent
  ctx.font = '700 32px Aeonik'
  ctx.fillText('yearn wrapped', pad, 100)
  ctx.textAlign = 'right'
  ctx.font = '26px Aeonik'
  ctx.fillStyle = muted
  ctx.fillText((options.demo ? 'Demo · ' : '') + (copy.range || '2026'), w - pad, 100)
  ctx.textAlign = 'left'
  ctx.font = '700 72px Aeonik'
  ctx.fillStyle = ink
  const top = h * 0.22
  const title = lines(ctx, copy.title, inner).slice(0, 3)
  title.forEach((line, i) => {
    ctx.fillText(line, pad, top + i * 77, inner)
  })
  ctx.font = '34px Aeonik'
  ctx.fillStyle = muted
  const captionY = top + title.length * 77
  const caption = lines(ctx, copy.line, inner)
  caption.slice(0, 3).forEach((line, i) => {
    ctx.fillText(line, pad, captionY + 42 * i, inner)
  })
  const visualY = Math.max(h * 0.45, captionY + Math.min(3, caption.length) * 42 + 22),
    visualH = h - visualY - 170
  if (copy.facts.length) {
    const row = Math.min(130, visualH / 3),
      col = inner / 2
    copy.facts.forEach((fact, i) => {
      const x = pad + (i % 2) * col,
        y = visualY + Math.floor(i / 2) * row
      ctx.fillStyle = muted
      ctx.font = '26px Aeonik'
      ctx.fillText(fact.label, x, y + 30)
      ctx.fillStyle = ink
      ctx.font = '700 45px Aeonik'
      ctx.fillText(fact.value, x, y + 87, col - 20)
    })
  } else if (card.id === 'vaults' && options.vaults?.length) {
    const cols = 2,
      row = Math.min(112, visualH / 3)
    options.vaults.slice(0, 6).forEach((v, i) => {
      const label = safeVaultLabel(v.label) || 'Yearn vault'
      const x = pad + ((i % cols) * inner) / cols,
        y = visualY + Math.floor(i / cols) * row + row * 0.5
      ctx.fillStyle = accent
      ctx.beginPath()
      ctx.arc(x + 26, y, 25, 0, 2 * Math.PI)
      ctx.fill()
      ctx.fillStyle = dark ? '#111b31' : 'white'
      ctx.textAlign = 'center'
      ctx.font = '700 23px Aeonik'
      ctx.fillText(label.slice(0, 1), x + 26, y + 8)
      ctx.fillStyle = ink
      ctx.textAlign = 'left'
      ctx.font = '700 34px Aeonik'
      ctx.fillText(label, x + 65, y + 12, inner / cols - 82)
    })
  } else if ((card.id === 'growth' || card.id === 'mvp') && copy.mode === 'usd' && card.chart?.length) {
    const data = card.chart
    const b = card.id === 'growth' ? deck.breakdown : null
    const values = data.flatMap((p) => (p.value == null ? [] : [p.value]))
    const domain = b?.domain ?? ([Math.min(...values), Math.max(...values)] as [number, number])
    const { line } = timelineGeometry(data, domain)
    const chartH = Math.min(visualH * 0.65, 320)
    ctx.save()
    ctx.translate(pad, visualY)
    ctx.scale(inner / 570, chartH / 130)
    ctx.translate(-15, -20)
    if (byVault && b)
      b.series.forEach((s) => {
        ctx.fillStyle = s.color
        ctx.globalAlpha = 0.68
        ctx.fill(new Path2D(contributionArea(b.data, s.key, domain)))
      })
    ctx.globalAlpha = 1
    ctx.strokeStyle = accent
    ctx.lineWidth = 2
    ctx.stroke(new Path2D(line))
    ctx.restore()
    if (byVault && b) {
      ctx.font = '22px Aeonik'
      b.series.forEach((s, i) => {
        const x = pad + ((i % 3) * inner) / 3,
          y = visualY + chartH + 35 + 32 * Math.floor(i / 3)
        ctx.fillStyle = s.color
        ctx.fillRect(x, y - 12, 12, 12)
        ctx.fillStyle = ink
        ctx.fillText(s.label.replace(/0x[\da-f]{40}/gi, 'Vault'), x + 22, y, inner / 3 - 26)
      })
    }
  } else if (card.id === 'loyalty') {
    const radius = Math.min(visualH * 0.39, 165),
      x = w / 2,
      y = visualY + radius + 16
    ctx.lineWidth = 22
    ctx.strokeStyle = dark ? '#33435e' : '#d1ddf4'
    ctx.beginPath()
    ctx.arc(x, y, radius, 0, 2 * Math.PI)
    ctx.stroke()
    ctx.strokeStyle = accent
    ctx.beginPath()
    ctx.arc(x, y, radius, -Math.PI / 2, Math.PI * 2 * Math.min(1, deck.hold / deck.days) - Math.PI / 2)
    ctx.stroke()
    ctx.fillStyle = ink
    ctx.font = '700 64px Aeonik'
    ctx.textAlign = 'center'
    ctx.fillText(String(deck.hold), x, y + 19)
    ctx.textAlign = 'left'
  } else if (card.id === 'rhythm' && options.months) {
    const months = options.months,
      max = Math.max(1, ...months.map((m) => m.count)),
      height = Math.min(visualH * 0.7, 230)
    Array.from({ length: 12 }).forEach((_, i) => {
      const key = '2026-' + String(i + 1).padStart(2, '0'),
        value = months.find((m) => m.month === key)?.count ?? 0
      const x = pad + (inner * i) / 12,
        y = visualY + height
      ctx.fillStyle = accent
      ctx.fillRect(x, y - (height * value) / max, inner / 18, (height * value) / max)
      ctx.font = '24px Aeonik'
      ctx.fillStyle = muted
      ctx.fillText(monthName(key, 'short')[0]!, x, y + 36)
    })
  } else {
    const img = await picture(copy.persona ? personaArt(copy.persona) : '/landing-orbit/yearn-symbol.svg')
    const size = Math.min(visualH - 28, inner * 0.55, 450)
    ctx.drawImage(img, (w - size) / 2, visualY, size, size)
    if (card.id === 'persona' && (copy.traits.length || copy.goTo)) {
      ctx.fillStyle = ink
      ctx.font = '27px Aeonik'
      ctx.textAlign = 'center'
      ctx.fillText(
        [...copy.traits, ...(copy.goTo ? ['Go-to vault: ' + copy.goTo] : [])].join('  ·  '),
        w / 2,
        visualY + size + 26,
        inner
      )
      ctx.textAlign = 'left'
    }
  }
  ctx.fillStyle = muted
  ctx.font = '24px Aeonik'
  if (copy.coverage) ctx.fillText(copy.coverage, pad, h - 115, inner)
  ctx.fillText(wrappedFooter(), pad, h - 65)
  if (options.ens) {
    ctx.textAlign = 'right'
    ctx.fillText(options.ens, w - pad, h - 65, inner * 0.48)
  }
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('PNG export failed.'))), 'image/png')
  )
}
