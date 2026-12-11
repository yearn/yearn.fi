export function resolveLocales(options?: { locales?: string[] }): string[] {
  let locale = 'en-US'
  if (typeof navigator !== 'undefined') {
    locale = navigator.language || 'fr-FR'
  }
  const locales = []
  if (options?.locales) {
    locales.push(...options.locales)
  }
  locales.push('en-US')
  locales.push(locale)
  return locales
}

export function formatApyDisplay(value: number, options?: { locales?: string[] }): string {
  if (value === Infinity || value === -Infinity) {
    return '∞%'
  }
  const safeValue = Number.isFinite(value) ? value : 0
  const percentValue = safeValue * 100
  if (percentValue >= 500) {
    return '≥ 500%'
  }
  const fractionDigits = resolveSignificantFractionDigits(percentValue)
  const formatter = new Intl.NumberFormat(resolveLocales(options), {
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits
  })
  return `${formatter.format(percentValue)}%`
}

export function normalizeApyDisplayValue(value: number): number {
  if (!Number.isFinite(value)) {
    return 0
  }
  const percentValue = value * 100
  const fractionDigits = resolveSignificantFractionDigits(percentValue)
  return Number(percentValue.toFixed(fractionDigits))
}

function resolveSignificantFractionDigits(value: number): number {
  const absValue = Math.abs(value)
  const digitsBefore = absValue >= 100 ? 3 : absValue >= 10 ? 2 : 1
  return Math.max(0, 3 - digitsBefore)
}
