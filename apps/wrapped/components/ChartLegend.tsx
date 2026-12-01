'use client'

import { type ReactNode, useId, useState } from 'react'

const previewCount = 3

export function ChartLegend<T>({
  items,
  heading,
  renderItems
}: {
  items: readonly T[]
  heading: ReactNode
  renderItems: (items: readonly T[]) => ReactNode
}) {
  const id = useId()
  const [expanded, setExpanded] = useState(false)
  const collapsible = items.length > previewCount
  const showAll = expanded && collapsible
  return (
    <div className="chart-legend" data-collapsible={collapsible}>
      <div className={showAll ? 'chart-legend-panel' : undefined} id={id}>
        {heading}
        {renderItems(collapsible && !showAll ? items.slice(0, previewCount) : items)}
      </div>
      {collapsible && (
        <button
          type="button"
          className="chart-legend-toggle"
          aria-expanded={showAll}
          aria-controls={id}
          onClick={() => setExpanded((current) => !current)}
        >
          {showAll ? 'Show less' : 'Show more'}
        </button>
      )}
    </div>
  )
}
