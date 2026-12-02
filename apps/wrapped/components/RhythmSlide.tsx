import { monthName } from '@wrapped/lib/monthlyActivity'
import type { TWrapped } from '@yearn/wrapped-contract'
export function RhythmSlide({ monthly }: { monthly: TWrapped['activity']['monthly'] }) {
  const max = Math.max(1, ...monthly.map((m) => m.count))
  return (
    <ol className="rhythm-bars" aria-label="Moves by month">
      {Array.from({ length: 12 }, (_, i) => {
        const key = '2026-' + String(i + 1).padStart(2, '0'),
          moves = monthly.find((m) => m.month === key)?.count ?? 0
        return (
          <li key={key} title={monthName(key, 'long') + ' · ' + moves + ' moves'}>
            <div className="rhythm-track">
              <i style={{ height: (100 * moves) / max + '%' }} />
            </div>
            <span aria-hidden="true">{monthName(key, 'short')[0]}</span>
            <span className="sr-only">
              {monthName(key, 'long')}: {moves} moves
            </span>
          </li>
        )
      })}
    </ol>
  )
}
