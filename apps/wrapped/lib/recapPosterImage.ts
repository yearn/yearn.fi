function posterTextLines(element: HTMLElement) {
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
  const lines = new Map<number, { left: number; text: string }>()
  const range = document.createRange()
  const addNode = (node: Node | null): void => {
    if (!node) return
    const chars = [...(node.textContent ?? '')]
    chars.reduce((offset, char) => {
      const end = offset + char.length
      range.setStart(node, offset)
      range.setEnd(node, end)
      const { top, left } = range.getBoundingClientRect()
      const line = lines.get(top)
      if (line) line.text += char
      else lines.set(top, { left, text: char })
      return end
    }, 0)
    addNode(walker.nextNode())
  }
  addNode(walker.nextNode())
  return lines
}

export async function renderRecapPosterImage(poster: HTMLElement): Promise<Blob> {
  const art = poster.querySelector<HTMLImageElement>('.custom-summary-art')
  if (art) await art.decode()
  const bounds = poster.getBoundingClientRect()
  const posterStyle = getComputedStyle(poster)
  const canvas = document.createElement('canvas')
  canvas.width = 1200
  canvas.height = 900
  const context = canvas.getContext('2d')
  if (!context || !bounds.width || !bounds.height) throw new Error('Card is not visible.')
  context.scale(canvas.width / bounds.width, canvas.height / bounds.height)
  context.beginPath()
  context.roundRect(0, 0, bounds.width, bounds.height, Number.parseFloat(posterStyle.borderTopLeftRadius))
  context.clip()
  context.fillStyle = posterStyle.backgroundColor
  context.fillRect(0, 0, bounds.width, bounds.height)
  if (art) {
    const box = art.getBoundingClientRect()
    context.drawImage(art, box.left - bounds.left, box.top - bounds.top, box.width, box.height)
  }

  poster.querySelectorAll<HTMLElement>('h2, p, dt, dd').forEach((element) => {
    const style = getComputedStyle(element)
    context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
    if ('letterSpacing' in context)
      context.letterSpacing = style.letterSpacing === 'normal' ? '0px' : style.letterSpacing
    context.fillStyle = style.color
    context.strokeStyle = style.webkitTextStrokeColor
    context.lineWidth = Number.parseFloat(style.webkitTextStrokeWidth) || 0.01
    const maxWidth = element.getBoundingClientRect().width
    posterTextLines(element).forEach(({ left, text }, top) => {
      const content = text.trim()
      const metrics = context.measureText(content)
      const visible =
        style.textOverflow === 'ellipsis' && metrics.width > maxWidth
          ? (() => {
              const chars = [...content]
              const last = chars.findLastIndex(
                (_, index) => context.measureText(chars.slice(0, index + 1).join('') + '…').width <= maxWidth
              )
              return chars.slice(0, last + 1).join('') + '…'
            })()
          : content
      const y = top - bounds.top + metrics.fontBoundingBoxAscent
      context.strokeText(visible, left - bounds.left, y)
      context.fillText(visible, left - bounds.left, y)
    })
  })

  return new Promise((resolve, reject) =>
    canvas.toBlob((image) => (image ? resolve(image) : reject(new Error('Could not create image.'))), 'image/png')
  )
}
