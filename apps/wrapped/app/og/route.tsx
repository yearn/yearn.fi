import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { personaArt } from '@wrapped/lib/persona'
import { wrappedFooter } from '@wrapped/lib/site'
import { readPreview } from '@wrapped/server/signedShares'
import { ImageResponse } from 'next/og'
export async function GET(request: Request) {
  const raw = new URL(request.url).searchParams
  const preview = await readPreview(raw)
  const copy = preview?.copy
  const title = copy?.title ?? 'Yearn Wrapped 2026'
  const detail = copy?.line ?? 'Your year in Yearn vaults.'
  const portrait =
    copy?.persona && ['persona', 'earned', 'mvp', 'growth'].includes(copy.id)
      ? await readFile(join(process.cwd(), 'public', personaArt(copy.persona)))
          .then((b) => 'data:image/png;base64,' + b.toString('base64'))
          .catch(() => undefined)
      : undefined
  return new ImageResponse(
    <div
      style={{
        display: 'flex',
        height: '100%',
        width: '100%',
        flexDirection: 'column',
        justifyContent: 'space-between',
        padding: '52px 64px',
        color: '#142245',
        backgroundColor: '#edf3ff',
        fontFamily: 'sans-serif'
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 28, color: '#1659ee' }}>
        <span>yearn wrapped</span>
        <span>
          {preview?.isDemo ? 'Fictional demo · ' : ''}
          {copy?.range ?? '2026'}
        </span>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 24 }}>
        <div style={{ display: 'flex', flex: 1, flexDirection: 'column' }}>
          <div style={{ display: 'flex', fontSize: title.length > 55 ? 50 : 70, fontWeight: 700, lineHeight: 1.05 }}>
            {title}
          </div>
          <div style={{ display: 'flex', fontSize: 32, marginTop: 24 }}>{detail}</div>
          {copy?.id === 'summary' && copy.facts.length > 0 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', marginTop: 22, fontSize: 24, gap: 18 }}>
              {copy.facts.map((f) => (
                <span key={f.label}>
                  {f.label} · {f.value}
                </span>
              ))}
            </div>
          )}
        </div>
        {/* biome-ignore lint/performance/noImgElement: ImageResponse renders embedded image bytes server-side. */}
        {portrait && <img src={portrait} width={240} height={240} alt="" />}
      </div>
      {copy?.coverage && <div style={{ display: 'flex', fontSize: 20 }}>{copy.coverage}</div>}
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 25 }}>
        <span>{wrappedFooter()}</span>
        <span>{preview?.name ?? ''}</span>
      </div>
    </div>,
    {
      width: 1200,
      height: 630,
      headers: {
        'Cache-Control': preview?.name ? 'public, max-age=60, s-maxage=300' : 'public, max-age=3600, s-maxage=3600'
      }
    }
  )
}
