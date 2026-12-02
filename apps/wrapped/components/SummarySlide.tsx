import type { TFact } from '@wrapped/lib/cards'
export function SummarySlide({ facts }: { facts: TFact[] }) {
  return (
    <dl className="summary-grid">
      {facts.map(({ label, value }) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  )
}
