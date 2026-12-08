export type TBentoPoster = {
  identity: string
  year: string
  persona?: { name: string; art?: string }
  stats: { label: string; value: string; detail?: string; vault?: { logo: string | null; symbol: string } }[]
  isDemo?: boolean
}

type TTile = { x: number; y: number; width: number; height: number }

const width = 1200
const height = 1500
const margin = 58
const gap = 22
const innerWidth = width - 2 * margin
const blue = '#0657f9'
const ice = '#dbe9ff'
const deep = '#09275f'
const ocean = '#0844bd'
const midBlue = '#1b64f5'
const white = '#fff'

function loadImage(source: string, crossOrigin?: 'anonymous'): Promise<HTMLImageElement | null> {
  const image = new Image()
  if (crossOrigin) image.crossOrigin = crossOrigin
  image.src = source
  const decoded = image.decode().then(
    () => image,
    () => null
  )
  if (!crossOrigin) return decoded

  return new Promise((resolve) => {
    const timeout = setTimeout(() => {
      image.removeAttribute('src')
      resolve(null)
    }, 2500)
    void decoded.then((result) => {
      clearTimeout(timeout)
      resolve(result)
    })
  })
}

async function loadPersona(source?: string): Promise<HTMLImageElement | null> {
  if (!source || !/^\/personas\/[a-z-]+\.svg$/.test(source)) return null
  const response = await fetch(source)
  if (!response.ok) return null
  // Keep the artwork and use the bento tile's navy in place of the full-page blue.
  const artwork = (await response.text())
    .replace('fill="#0657F9"', `fill="${deep}"`)
    .replace('fill="#0B5CF9"', 'fill="#0B5CF9" fill-opacity=".28"')
  return loadImage(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(artwork)}`)
}

const posterFont = (size: number, bold: boolean) => `${bold ? 700 : 400} ${size}px Aeonik, Arial, sans-serif`

function text(
  ctx: CanvasRenderingContext2D,
  value: string,
  x: number,
  y: number,
  availableWidth: number,
  size: number,
  bold = false
) {
  ctx.font = posterFont(size, bold)
  const measured = ctx.measureText(value).width
  if (measured > availableWidth) ctx.font = posterFont(Math.max(28, (size * availableWidth) / measured), bold)
  ctx.fillText(value, x, y, availableWidth)
}

function fittingPrefix(ctx: CanvasRenderingContext2D, value: string, availableWidth: number): string {
  const characters = Array.from(value)
  const overflow = characters.findIndex(
    (_, index) => ctx.measureText(characters.slice(0, index + 1).join('')).width > availableWidth
  )
  return overflow === -1 ? value : characters.slice(0, overflow).join('')
}

function vaultName(ctx: CanvasRenderingContext2D, name: string, x: number, y: number, availableWidth: number) {
  const value = name.trim().replace(/\s+/g, ' ')
  const maxSize = 72
  const minSize = 44
  ctx.font = posterFont(maxSize, true)
  const fitted = Math.min(maxSize, (maxSize * availableWidth) / ctx.measureText(value).width)
  if (fitted >= minSize) {
    ctx.font = posterFont(fitted, true)
    ctx.fillText(value, x, y)
    return
  }

  ctx.font = posterFont(minSize, true)
  const prefix = fittingPrefix(ctx, value, availableWidth)
  const lastSpace = prefix.lastIndexOf(' ')
  const firstLine = lastSpace > 0 ? prefix.slice(0, lastSpace) : prefix
  const remainder = value.slice(firstLine.length).trimStart()
  const secondLine =
    ctx.measureText(remainder).width > availableWidth
      ? `${fittingPrefix(ctx, remainder, availableWidth - ctx.measureText('…').width).trimEnd()}…`
      : remainder
  ctx.fillText(firstLine, x, y)
  ctx.fillText(secondLine, x, y + 48)
}

function vaultMark(
  ctx: CanvasRenderingContext2D,
  logo: HTMLImageElement | null,
  symbol: string,
  x: number,
  y: number,
  size: number
) {
  const centerX = x + size / 2
  const centerY = y + size / 2
  ctx.save()
  ctx.beginPath()
  ctx.arc(centerX, centerY, size / 2, 0, Math.PI * 2)
  ctx.fillStyle = white
  ctx.fill()
  if (logo) {
    const scale = (size - 12) / Math.max(logo.naturalWidth, logo.naturalHeight)
    const width = logo.naturalWidth * scale
    const height = logo.naturalHeight * scale
    ctx.clip()
    ctx.drawImage(logo, centerX - width / 2, centerY - height / 2, width, height)
  } else {
    ctx.fillStyle = deep
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    text(ctx, symbol.trim().slice(0, 2).toUpperCase() || '—', centerX, centerY, size - 16, size * 0.32, true)
  }
  ctx.restore()
}

function statTile(
  ctx: CanvasRenderingContext2D,
  tile: TTile,
  stat: TBentoPoster['stats'][number],
  background: string,
  vaultLogo: HTMLImageElement | null,
  hero = false
) {
  const { x, y, width, height } = tile
  ctx.fillStyle = background
  ctx.fillRect(x, y, width, height)
  ctx.fillStyle = background === ice ? deep : white
  const badgeSize = 128
  const labelWidth = width - 76 - (stat.vault ? badgeSize + 20 : 0)
  text(ctx, stat.label, x + 38, y + 37, labelWidth, 34)
  if (stat.detail) vaultName(ctx, stat.detail, x + 38, y + 80, labelWidth)
  if (stat.vault) vaultMark(ctx, vaultLogo, stat.vault.symbol, x + width - 38 - badgeSize, y + 37, badgeSize)
  const size = hero ? Math.min(164, width * 0.27) : 76
  ctx.textBaseline = 'bottom'
  text(ctx, stat.value, x + 38, y + height - 29, width - 76, size, true)
  ctx.textBaseline = 'top'
}

function personaTile(ctx: CanvasRenderingContext2D, tile: TTile, name: string, art: HTMLImageElement | null) {
  const { x, y, width, height } = tile
  ctx.fillStyle = deep
  ctx.fillRect(x, y, width, height)
  if (art) {
    const artWidth = Math.min(width * 1.1, height * 1.1)
    ctx.save()
    ctx.beginPath()
    ctx.rect(x, y, width, height)
    ctx.clip()
    ctx.drawImage(art, x + width - artWidth, y, artWidth, artWidth * 1.25)
    ctx.restore()
  }
  ctx.fillStyle = white
  text(ctx, 'Personality', x + 38, y + 37, width - 76, 34)
  const size = Math.min(84, width * 0.19)
  ctx.textBaseline = 'bottom'
  text(ctx, name, x + 38, y + height - 29, width - 76, size, true)
  ctx.textBaseline = 'top'
}

export async function renderBentoPoster(canvas: HTMLCanvasElement, data: TBentoPoster): Promise<void> {
  const [hero, ...supporting] = data.stats
  const supportingRows = Math.ceil(supporting.length / 2)
  const baseRows = Math.min(supportingRows, 2)
  const y = data.identity ? 232 : 150
  const tileSpace = height - y - margin - baseRows * gap
  const topFraction = baseRows === 2 ? 0.44 : baseRows === 1 ? 0.55 : 1
  const topHeight = tileSpace * topFraction
  const supportingHeight = (tileSpace - topHeight) / Math.max(1, baseRows)
  const posterHeight = height + (supportingRows - baseRows) * (supportingHeight + gap)
  const [logo, art, vaultLogos] = await Promise.all([
    loadImage('/yearn-wrapped-lockup.svg'),
    loadPersona(data.persona?.art).catch(() => null),
    // Anonymous CORS keeps the shared canvas exportable when drawing a token image.
    Promise.all(data.stats.map(({ vault }) => (vault?.logo ? loadImage(vault.logo, 'anonymous') : null))),
    document.fonts.load('400 34px Aeonik').catch(() => []),
    document.fonts.load('700 76px Aeonik').catch(() => [])
  ])
  canvas.width = width
  canvas.height = Math.ceil(posterHeight)
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Image export is unavailable in this browser.')

  ctx.fillStyle = blue
  ctx.fillRect(0, 0, width, canvas.height)
  ctx.fillStyle = white
  ctx.textBaseline = 'top'
  if (logo) ctx.drawImage(logo, margin + 6, 64, 345, 45)
  else text(ctx, 'Yearn Wrapped', margin + 6, 64, 345, 44, true)
  ctx.textAlign = 'right'
  text(ctx, data.isDemo ? `Demo · ${data.year}` : data.year, width - margin - 6, 67, 280, 32)
  ctx.textAlign = 'left'
  if (data.identity) text(ctx, data.identity, margin + 6, 134, innerWidth - 12, 67, true)

  if (!hero && !data.persona) return
  const heroWidth = data.persona ? ((innerWidth - gap) * 7) / 12 : innerWidth
  if (hero) statTile(ctx, { x: margin, y, width: heroWidth, height: topHeight }, hero, ice, vaultLogos[0] ?? null, true)
  if (data.persona) {
    const x = hero ? margin + heroWidth + gap : margin
    personaTile(ctx, { x, y, width: width - x - margin, height: topHeight }, data.persona.name, art)
  }

  const supportingY = y + topHeight + gap
  const colors = [midBlue, ocean]
  const pairedWidth = innerWidth - gap
  supporting.forEach((stat, index) => {
    const column = index % 2
    const row = Math.floor(index / 2)
    const leftShare = supportingRows === 1 ? 0.5 : row % 2 === 0 ? 0.56 : 0.44
    const leftWidth = Math.round(pairedWidth * leftShare)
    const tileWidth = column === 1 ? pairedWidth - leftWidth : index === supporting.length - 1 ? innerWidth : leftWidth
    const x = column === 0 ? margin : margin + leftWidth + gap
    statTile(
      ctx,
      { x, y: supportingY + row * (supportingHeight + gap), width: tileWidth, height: supportingHeight },
      stat,
      colors[column]!,
      vaultLogos[index + 1] ?? null
    )
  })
}
