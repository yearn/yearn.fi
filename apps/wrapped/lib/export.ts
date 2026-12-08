import { balanceMarkers } from '@wrapped/lib/balanceMarkers'
import { isBalanceCard, type TCard } from '@wrapped/lib/cards'
import { chartGeometry } from '@wrapped/lib/chart'
import { activityAxisMax, activityTypes, type TActivityBreakdownBar } from '@wrapped/lib/monthlyActivity'
import { type TTimelinePoint, timelineGeometry } from '@wrapped/lib/performanceTimeline'
import { contributionArea, formatStackValue, type TStackedTimeline } from '@wrapped/lib/portfolioBreakdown'
import { summaryPoster } from '@wrapped/lib/summaryPoster'
import { vaultsByClosingBalance } from '@wrapped/lib/vaultBalanceBreakdown'

function textLines(ctx: CanvasRenderingContext2D, text: string, width: number): string[] {
  return text.split(/\s+/).reduce<string[]>(
    (lines, word) => {
      const previous = lines.at(-1) ?? ''
      if (ctx.measureText(`${previous} ${word}`).width <= width) {
        lines[lines.length - 1] = `${previous} ${word}`.trim()
        return lines
      }
      lines.push(word)
      return lines
    },
    ['']
  )
}

function drawVaultBreakdown(
  ctx: CanvasRenderingContext2D,
  card: TCard,
  breakdown: TStackedTimeline,
  accent: string,
  text: string
) {
  ctx.save()
  ctx.translate(120, 560)
  ctx.scale(960 / 570, 195 / 130)
  ctx.translate(-15, -20)
  breakdown.series.forEach(({ key, color }) => {
    const path = new Path2D(contributionArea(breakdown.data, key, breakdown.domain))
    ctx.fillStyle = color
    ctx.globalAlpha = 0.3
    ctx.fill(path)
    ctx.strokeStyle = color
    ctx.globalAlpha = 1
    ctx.stroke(path)
  })
  ctx.restore()
  ctx.save()
  ctx.translate(120, 560)
  ctx.strokeStyle = accent
  ctx.lineWidth = 4
  strokeTimeline(
    ctx,
    card.chart?.map(({ label, ...point }) => ({ date: label, ...point })) ?? [],
    breakdown.domain,
    195
  )
  ctx.restore()
  ctx.font = '18px AeonikMono'
  ctx.fillStyle = text
  ctx.textAlign = 'left'
  ctx.fillText(breakdown.data[0]?.date ?? '', 120, 785)
  ctx.textAlign = 'right'
  ctx.fillText(breakdown.data.at(-1)?.date ?? '', 1080, 785)
  const cutoff = breakdown.data.at(-1)
  ctx.font = '22px Aeonik'
  ctx.textAlign = 'left'
  const unit = isBalanceCard(card.id) || card.chainBreakdown ? 'usd' : 'index'
  const legendSeries = unit === 'usd' ? vaultsByClosingBalance(breakdown) : breakdown.series
  legendSeries.forEach(({ key, color, label, partialAtClose }, index) => {
    const x = 120 + (index % 3) * 330
    const y = 836 + Math.floor(index / 3) * 36
    ctx.fillStyle = color
    ctx.fillRect(x, y - 11, 10, 10)
    ctx.fillStyle = text
    ctx.fillText(label, x + 16, y, 184)
    ctx.fillText(formatStackValue(cutoff?.[key], unit, partialAtClose), x + 205, y, 100)
  })
  ctx.textAlign = 'center'
}

function strokeTimeline(
  ctx: CanvasRenderingContext2D,
  points: TTimelinePoint[],
  domain: [number, number],
  height: number
) {
  const { line, partialLine } = timelineGeometry(points, domain)
  const scaleX = 960 / 570
  const scaleY = height / 130
  const transform = new DOMMatrix([scaleX, 0, 0, scaleY, -15 * scaleX, -20 * scaleY])
  ctx.lineCap = 'round'
  const complete = new Path2D()
  complete.addPath(new Path2D(line), transform)
  ctx.stroke(complete)
  const partial = new Path2D()
  partial.addPath(new Path2D(partialLine), transform)
  ctx.setLineDash([8, 8])
  ctx.stroke(partial)
}

function drawActivityBreakdown(
  ctx: CanvasRenderingContext2D,
  bars: TActivityBreakdownBar[],
  accent: string,
  text: string
) {
  const max = activityAxisMax(bars)
  const slotWidth = 960 / bars.length
  const width = slotWidth * 0.7
  const baseline = 785
  const height = 195
  ctx.font = '18px AeonikMono'
  bars.forEach(({ label, count, byType }, index) => {
    const x = 120 + slotWidth * (index + 0.5)
    if (byType) {
      activityTypes.reduce((bottom, { key, color }) => {
        const segmentHeight = (byType[key] / max) * height
        ctx.fillStyle = key === 'deposits' ? accent : color
        ctx.fillRect(x - width / 2, bottom - segmentHeight, width, segmentHeight)
        return bottom - segmentHeight
      }, baseline)
    } else {
      const barHeight = (count / max) * height
      ctx.fillStyle = accent
      ctx.fillRect(x - width / 2, baseline - barHeight, width, barHeight)
    }
    ctx.fillStyle = text
    if (bars.length <= 12 || index % 3 === 0) ctx.fillText(label, x, 817)
  })
  if (bars.some((bar) => bar.byType)) {
    ctx.font = '22px Aeonik'
    ctx.textAlign = 'left'
    activityTypes.forEach(({ key, label, color }, index) => {
      const x = 120 + index * 193
      ctx.fillStyle = key === 'deposits' ? accent : color
      ctx.fillRect(x, 867, 12, 12)
      ctx.fillStyle = text
      ctx.fillText(label, x + 19, 879)
    })
    ctx.textAlign = 'center'
  }
}

export async function renderCard(
  card: TCard,
  isDemo: boolean,
  breakdown: TStackedTimeline | null = null
): Promise<Blob> {
  if (card.id === 'identity') throw new Error('Identity cards cannot be exported.')
  await document.fonts.ready
  const canvas = document.createElement('canvas')
  canvas.width = 1200
  canvas.height = 1200
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Image export is unavailable in this browser.')
  const png = () =>
    new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Could not create image.'))), 'image/png')
    )
  if (card.personaArt) {
    canvas.height = 1500
    const art = new Image()
    const logo = new Image()
    art.src = card.personaArt
    logo.src = '/yearn-wrapped-lockup.svg'
    await Promise.all([art.decode(), logo.decode()])
    ctx.drawImage(art, 0, 0, 1200, 1500)
    ctx.drawImage(logo, 96, 120, 360, 47)
    ctx.fillStyle = '#fff'
    if (isDemo) {
      ctx.font = '700 34px Aeonik'
      ctx.fillText('Demo', 96, 932)
    }
    ctx.font = '700 126px Aeonik'
    ctx.fillText(card.value, 96, 1075, 1008)
    ctx.font = '46px Aeonik'
    ctx.fillText(card.line, 96, 1175, 1008)
    ctx.fillStyle = '#dceaff'
    ctx.font = '40px Aeonik'
    textLines(ctx, card.note, 1008).forEach((line, index) => {
      ctx.fillText(line, 96, 1260 + index * 46)
    })
    return png()
  }
  if (card.id === 'summary') {
    canvas.height = 900
    const poster = new Image()
    poster.src = summaryPoster(card, isDemo)
    await poster.decode()
    ctx.drawImage(poster, 0, 0)
    return png()
  }
  const styles = getComputedStyle(document.documentElement)
  const isLight = document.documentElement.dataset.theme === 'light'
  const background = styles.getPropertyValue('--color-app').trim() || '#0a0a0a'
  const text = styles.getPropertyValue('--color-text-primary').trim() || '#fafafa'
  const secondary = styles.getPropertyValue('--color-text-secondary').trim() || '#b8c0cd'
  const accent = styles.getPropertyValue('--color-primary').trim() || '#0657f9'
  ctx.fillStyle = background
  ctx.fillRect(0, 0, 1200, 1200)
  const glow = ctx.createRadialGradient(900, 250, 0, 900, 250, 650)
  glow.addColorStop(0, isLight ? '#eaf1ff' : '#102b52')
  glow.addColorStop(1, background)
  ctx.fillStyle = glow
  ctx.fillRect(0, 0, 1200, 1200)
  const logo = new Image()
  logo.src = '/yearn-wrapped-lockup.svg'
  await logo.decode()
  ctx.filter = isLight ? 'invert(1)' : 'none'
  ctx.drawImage(logo, 72, 60, 260, 32)
  ctx.filter = 'none'
  ctx.textAlign = 'center'
  ctx.fillStyle = secondary
  ctx.font = '24px AeonikMono'
  ctx.fillText(card.title.toUpperCase(), 600, 210)
  ctx.fillStyle = text
  ctx.font = `700 ${Math.min(106, 1500 / Math.max(card.value.length, 1))}px Aeonik`
  ctx.fillText(card.value, 600, 380, 1056)
  const earlyRank = card.earlyVault?.rank
  if (earlyRank) {
    ctx.fillStyle = accent
    ctx.font = '700 108px Aeonik'
    ctx.fillText(earlyRank, 600, 645, 960)
    ctx.fillStyle = text
    ctx.font = '24px Aeonik'
    ctx.fillText('of depositors', 600, 680, 960)
  }
  ctx.font = '32px Aeonik'
  const lifetimeDays = card.loyalty?.lifetimeDays
  const captionY = card.loyalty ? 875 + (lifetimeDays !== undefined ? 100 : 0) : earlyRank ? 715 : 460
  textLines(ctx, card.line, 960).forEach((line, index) => {
    ctx.fillText(line, 600, captionY + index * 42)
  })
  if (card.loyalty) {
    const { days, period } = card.loyalty
    if (period) {
      const start = -Math.PI / 2
      const sweep = 2 * Math.PI
      ctx.lineWidth = 16
      ctx.strokeStyle = secondary
      ctx.beginPath()
      ctx.arc(600, 690, 128, start, start + sweep)
      ctx.stroke()
      ctx.strokeStyle = accent
      ctx.beginPath()
      ctx.arc(600, 690, 128, start, start + sweep * Math.min(1, days / period))
      ctx.stroke()
    }
    ctx.font = period ? '700 64px Aeonik' : '700 108px Aeonik'
    ctx.fillText(days.toLocaleString('en-US'), 600, 699)
    ctx.font = '24px Aeonik'
    ctx.fillText(period ? `of ${period} days elapsed` : 'consecutive days', 600, 737, 220)
    if (lifetimeDays !== undefined) {
      ctx.font = '700 42px Aeonik'
      ctx.fillText(`${lifetimeDays.toLocaleString('en-US')} consecutive days`, 600, 905, 960)
    }
  } else if (breakdown) {
    drawVaultBreakdown(ctx, card, breakdown, accent, text)
  } else if (card.activityByType?.length) {
    drawActivityBreakdown(ctx, card.activityByType, accent, text)
  } else if (card.chart?.some((point) => point.value !== null)) {
    const geometry = chartGeometry(card.chart, 960, 140)
    ctx.save()
    ctx.translate(120, 590)
    ctx.strokeStyle = accent
    ctx.fillStyle = accent
    ctx.lineWidth = 5
    if (card.chartKind === 'bars')
      geometry.bars.forEach((bar) => {
        ctx.fillRect(bar.x, 140 - bar.height, bar.width, bar.height)
      })
    else if (isBalanceCard(card.id)) {
      const points = card.chart.map(({ label, ...point }) => ({ date: label, ...point }))
      ctx.save()
      ctx.lineWidth = 1
      ctx.globalAlpha = 0.35
      balanceMarkers(points, card.flowDays).forEach((marker) => {
        marker.types.forEach(({ key, color }, index) => {
          ctx.strokeStyle = key === 'deposits' ? accent : color
          ctx.beginPath()
          ctx.moveTo(marker.fraction * 960, (140 * index) / marker.types.length)
          ctx.lineTo(marker.fraction * 960, (140 * (index + 1)) / marker.types.length)
          ctx.stroke()
        })
      })
      ctx.restore()
      strokeTimeline(ctx, points, [0, geometry.max], 140)
    } else ctx.stroke(new Path2D(geometry.line))
    ctx.restore()
    ctx.font = '18px AeonikMono'
    ctx.fillStyle = secondary
    ctx.textAlign = 'left'
    ctx.fillText(geometry.first ?? '', 120, 765)
    ctx.textAlign = 'right'
    ctx.fillText(geometry.last ?? '', 1080, 765)
    ctx.textAlign = 'center'
    ctx.fillText(
      card.chartKind === 'bars'
        ? card.localHours
          ? 'Events · Local time'
          : 'Events · UTC'
        : isBalanceCard(card.id)
          ? 'Balance · USD'
          : `Index · ${geometry.min.toFixed(1)}–${geometry.max.toFixed(1)}`,
      600,
      765
    )
  }
  card.facts.forEach((fact, index) => {
    const x = 120 + (960 * (index + 0.5)) / card.facts.length
    ctx.fillStyle = text
    ctx.font = '700 48px Aeonik'
    ctx.fillText(fact.value, x, 850)
    ctx.fillStyle = secondary
    ctx.font = '23px Aeonik'
    ctx.fillText(fact.label, x, 890)
  })
  ctx.font = '24px Aeonik'
  ctx.fillStyle = secondary
  const notes = textLines(
    ctx,
    card.id === 'return-breakdown' && !breakdown
      ? 'Vault contributions are unavailable.'
      : card.activityByType && !card.activityByType.every((bar) => bar.byType)
        ? card.localHours
          ? `Activity types are unavailable · ${card.localHours.timeZone}`
          : 'Activity types are unavailable for some months.'
        : card.note,
    1010
  )
  notes.forEach((line, index) => {
    ctx.fillText(line, 600, 975 + index * 32)
  })
  ctx.font = '20px AeonikMono'
  ctx.fillText(isDemo ? 'FICTIONAL DEMO · 2026' : 'YEAR IN REVIEW · 2026', 600, 1150)
  return png()
}
