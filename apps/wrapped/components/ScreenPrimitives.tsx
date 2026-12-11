export function Hero({ value, label, heading = false }: { value: string; label: string; heading?: boolean }) {
  return (
    <div className="screen-hero" role={heading ? 'heading' : undefined} aria-level={heading ? 1 : undefined}>
      <strong>{value}</strong>
      <p>{label}</p>
    </div>
  )
}
export function Note({ children }: { children: React.ReactNode }) {
  return <p className="screen-note">{children}</p>
}
