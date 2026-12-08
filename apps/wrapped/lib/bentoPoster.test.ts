import { renderBentoPoster } from '@wrapped/lib/bentoPoster'
import { afterEach, expect, it, vi } from 'vitest'

const fontSize = (font: string) => Number(font.match(/([\d.]+)px/)?.[1])

afterEach(() => vi.unstubAllGlobals())

it('staggers paired tiles while fitting vault names beside their logos', async () => {
  const draws: { value: string; x: number; y: number; size: number; width: number }[] = []
  const tiles: { x: number; width: number }[] = []
  const logoEdges: number[] = []
  const noop = () => undefined
  const context = {
    font: '',
    fillRect(x: number, _y: number, width: number) {
      tiles.push({ x, width })
    },
    drawImage: noop,
    save: noop,
    restore: noop,
    beginPath: noop,
    fill: noop,
    clip: noop,
    arc(x: number, _y: number, radius: number) {
      logoEdges.push(x - radius)
    },
    measureText(value: string) {
      return { width: Array.from(value).length * fontSize(this.font) * 0.55 }
    },
    fillText(value: string, x: number, y: number) {
      draws.push({ value, x, y, size: fontSize(this.font), width: this.measureText(value).width })
    }
  }
  const canvas = { getContext: () => context } as unknown as HTMLCanvasElement
  vi.stubGlobal('document', { fonts: { load: () => Promise.resolve([]) } })
  vi.stubGlobal(
    'Image',
    class {
      naturalWidth = 128
      naturalHeight = 128
      decode = () => Promise.resolve()
    }
  )

  const longName = 'Concentrated Wrapped Ether and Staked Stablecoin Strategy Portfolio Vault'
  await renderBentoPoster(canvas, {
    identity: '0x1234…abcd',
    year: '2026',
    persona: { name: 'Stable Farmer' },
    stats: [
      { label: 'Portfolio return', value: '+7.42%' },
      { label: 'Vault earnings', value: '$184.75' },
      { label: 'Longest hold', value: '320 days' },
      {
        label: 'Best vault by return',
        value: '+11.80%',
        detail: longName,
        vault: { logo: '/weth.png', symbol: 'WETH' }
      },
      {
        label: 'Best vault by USD earnings',
        value: '$105.24',
        detail: 'USDC',
        vault: { logo: '/usdc.png', symbol: 'USDC' }
      }
    ]
  })

  const [upperLeft, upperRight, lowerLeft, lowerRight] = tiles.slice(-4)
  expect(upperLeft!.width).toBeGreaterThan(upperRight!.width)
  expect(lowerLeft!.width).toBeLessThan(lowerRight!.width)
  expect(upperLeft!.x).toBe(lowerLeft!.x)
  expect(upperRight!.x + upperRight!.width).toBe(lowerRight!.x + lowerRight!.width)
  const gutter = upperRight!.x - (upperLeft!.x + upperLeft!.width)
  expect(gutter).toBeGreaterThan(0)
  expect(lowerRight!.x - (lowerLeft!.x + lowerLeft!.width)).toBe(gutter)

  const heading = draws.find(({ value }) => value === 'Best vault by return')!
  const metric = draws.find(({ value }) => value === '+11.80%')!
  const nameLines = draws.filter(({ x, y }) => x === heading.x && y > heading.y && y < metric.y)
  expect(nameLines).toHaveLength(2)
  const displayedName = nameLines
    .map(({ value }) => value)
    .join('')
    .replaceAll(' ', '')
  expect(longName.replaceAll(' ', '').startsWith(displayedName.slice(0, -1))).toBe(true)
  expect(nameLines[1]!.value.endsWith('…')).toBe(true)
  expect(nameLines.map(({ size }) => size)).toEqual([44, 44])
  nameLines.forEach((line) => {
    expect(line.x + line.width).toBeLessThanOrEqual(logoEdges[0]!)
    expect(line.y + line.size).toBeLessThan(metric.y - metric.size)
  })
  expect(draws.find(({ value }) => value === 'USDC')?.size).toBe(72)
})
