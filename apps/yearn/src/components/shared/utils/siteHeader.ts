export function getSiteHeaderElement(): HTMLElement | null {
  return typeof document === 'undefined' ? null : document.getElementById('site-header-stack')
}

export function getSiteHeaderHeight(): number {
  return getSiteHeaderElement()?.getBoundingClientRect().height ?? 0
}
