'use client'

import { type ReactNode, useId, useLayoutEffect, useRef, useState } from 'react'

const defaultPreviewCount = 3

export function ChartLegend<T>({
  items,
  heading,
  inlineToggle = false,
  renderItems
}: {
  items: readonly T[]
  heading: ReactNode
  inlineToggle?: boolean
  renderItems: (items: readonly T[]) => ReactNode
}) {
  const id = useId()
  const [expanded, setExpanded] = useState(false)
  const legend = useRef<HTMLDivElement>(null)
  const [previewCount, setPreviewCount] = useState(defaultPreviewCount)
  useLayoutEffect(() => {
    if (!inlineToggle) return
    const grid = legend.current?.querySelector('.chart-legend-items')
    if (!grid) return
    const measure = () => {
      const columns = getComputedStyle(grid).gridTemplateColumns.split(' ').length
      setPreviewCount(columns)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(grid)
    return () => observer.disconnect()
  }, [inlineToggle, items.length])
  const collapsible = items.length > previewCount
  const showAll = expanded && collapsible
  const toggle = collapsible && (
    <button
      type="button"
      className="chart-legend-toggle"
      aria-expanded={showAll}
      aria-controls={id}
      onClick={() => setExpanded((current) => !current)}
    >
      {showAll ? 'Show less' : 'Show more'}
    </button>
  )
  return (
    <div ref={legend} className="chart-legend" data-collapsible={collapsible}>
      {inlineToggle && (
        <div className="chart-legend-heading">
          {heading}
          {toggle}
        </div>
      )}
      <div className={showAll ? 'chart-legend-panel' : undefined} id={id}>
        {!inlineToggle && heading}
        {renderItems(collapsible && !showAll ? items.slice(0, previewCount) : items)}
      </div>
      {!inlineToggle && toggle}
    </div>
  )
}
