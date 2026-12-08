import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { buildCards, shortAddress } from '@wrapped/lib/cards'
import { checkRecapHistory } from '@wrapped/lib/storyData'
import { summaryPosterSvg } from '@wrapped/lib/summaryPoster'
import { fetchRecap } from '@wrapped/server/recap'
import { loadStoredStory, usesStoredRecaps } from '@wrapped/server/storedRecap'
import sharp from 'sharp'

export async function GET(request: Request, { params }: { params: Promise<{ address: string }> }) {
  const { address } = await params
  if (!/^0x[a-fA-F0-9]{40}$/.test(address)) return new Response(null, { status: 400 })
  try {
    const stored = usesStoredRecaps()
    const story = stored ? await loadStoredStory(address, request) : undefined
    const recap = stored ? story?.payload : await fetchRecap(address, request.signal, undefined, true)
    if (!recap) throw Error('No Yearn history found for this address')
    checkRecapHistory(recap)
    const summary = buildCards(recap, undefined, undefined, [], story?.identities, story?.snapshotStory, undefined, {
      forPublicImage: true
    }).find((card) => card.id === 'summary')
    if (!summary) throw new Error('Missing summary')
    const artwork = summary.summaryPersona
      ? await readFile(join(process.cwd(), 'public', summary.summaryPersona.art), 'utf8').catch(() => undefined)
      : undefined
    const png = await sharp(Buffer.from(summaryPosterSvg(summary, 'og', artwork, shortAddress(recap.address))))
      .png()
      .toBuffer()
    return new Response(new Uint8Array(png), {
      headers: { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=300, s-maxage=900' }
    })
  } catch {
    return new Response(null, {
      status: 302,
      headers: { Location: '/wrapped-og-white.png', 'Cache-Control': 'no-store' }
    })
  }
}
