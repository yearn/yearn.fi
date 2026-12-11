export function SummaryHeading() {
  return (
    <header className="story-visual-title">
      <h1>
        Your year with {/* biome-ignore lint/performance/noImgElement: serve the static SVG wordmark directly. */}
        <img className="summary-typemark" src="/yearn-text.svg" alt="Yearn" />
      </h1>
    </header>
  )
}
