import { readFile } from 'node:fs/promises'
import { setTimeout as sleep } from 'node:timers/promises'
import { parseArgs } from 'node:util'
import { getPersona, type TPersona } from '@wrapped/lib/persona'
import { localHourClock, parseWrapped, readHistoryCache, vaultIdentitiesSchema } from '@yearn/wrapped-contract'
import { recapMetrics, summarize, type TMeasurement } from './launchMetrics'

const { values } = parseArgs({
  options: {
    wallets: { type: 'string' },
    origin: { type: 'string' },
    'rps-per-route': { type: 'string' },
    'max-uncached-in-flight': { type: 'string' },
    'max-uncached-error-rate': { type: 'string', default: '0.01' },
    'time-zone': { type: 'string', default: 'UTC' },
    help: { type: 'boolean' }
  }
})
async function runAtRate<T>(rows: T[], rate: number, limit: number, send: (row: T, index: number) => Promise<void>) {
  const queue = rows.entries(),
    start = performance.now()
  let late = 0
  async function worker() {
    for (const [index, row] of queue) {
      const target = start + (index * 1000) / rate
      if (performance.now() < target) await sleep(target - performance.now())
      if (performance.now() - target > 1000 / rate) late++
      await send(row, index)
    }
  }
  await Promise.all(Array.from({ length: Math.min(rows.length, limit) }, worker))
  return late
}
async function check() {
  if (values.help) {
    console.log(
      'checkLaunch --wallets sample.tsv --origin https://staging.example --rps-per-route N --max-uncached-in-flight N [--max-uncached-error-rate 0.01] [--time-zone UTC]'
    )
    return
  }
  if (!values.origin || !values.wallets) throw new Error('Provide staging origin and wallet sample.')
  const origin = new URL(values.origin).origin,
    rate = Number(values['rps-per-route']),
    limit = Number(values['max-uncached-in-flight']),
    budget = Number(values['max-uncached-error-rate'])
  if (
    !Number.isFinite(rate) ||
    rate <= 0 ||
    !Number.isSafeInteger(limit) ||
    limit < 1 ||
    !Number.isFinite(budget) ||
    budget < 0 ||
    budget >= 1
  )
    throw new Error('Provide positive RPS, a positive integer cold-build limit and an error budget >=0 and <1.')
  const sample = (await readFile(values.wallets, 'utf8'))
    .trim()
    .split(/\r?\n/)
    .map((line) => {
      const [wallet, timeZone = values['time-zone']!] = line.trim().split(/\s+/)
      if (!wallet || !/^0x[\da-f]{40}$/i.test(wallet) || !localHourClock(timeZone))
        throw new Error('Invalid wallet or time zone.')
      return { address: wallet.toLowerCase(), timeZone }
    })
  if (new Set(sample.map((row) => row.address)).size !== sample.length)
    throw new Error('Sample must contain distinct wallets.')
  const personas = new Map<TPersona, number>(),
    recaps: TMeasurement[] = [],
    images: TMeasurement[] = [],
    previews: URL[] = []
  const lateRecaps = await runAtRate(sample, rate, limit, async ({ address, timeZone }, index) => {
    const params = new URLSearchParams({ address, year: '2026', story: '1', timeZone })
    const row: TMeasurement = { cache: 'unknown', start: performance.now(), end: 0, ok: false }
    try {
      const res = await fetch(new URL('/api/recap?' + params, origin), { signal: AbortSignal.timeout(185000) })
      row.cache = readHistoryCache(res.headers)
      if (!res.ok) {
        await res.body?.cancel()
        return
      }
      const result = await res.json(),
        payload = parseWrapped(result.payload),
        identities = vaultIdentitiesSchema.parse({ vaults: result.identities }).vaults
      if (
        payload.source !== 'yearn-holdings' ||
        payload.address.toLowerCase() !== address ||
        payload.activity.localHours?.timeZone !== localHourClock(timeZone)?.resolvedOptions().timeZone
      )
        return
      const card = index % 2 ? 'summary' : 'persona',
        preview = new URL('/og', origin)
      preview.search = result.signedShares?.[card]?.pct ?? ''
      if (!preview.searchParams.has('sig') || preview.searchParams.get('card') !== card) return
      preview.searchParams.set('address', address)
      previews.push(preview)
      const { name } = getPersona(payload, identities)
      personas.set(name, (personas.get(name) ?? 0) + 1)
      row.ok = true
    } catch {
    } finally {
      row.end = performance.now()
      recaps.push(row)
    }
  })
  const lateImages = await runAtRate(previews, rate, limit, async (url) => {
    const row: TMeasurement = { cache: 'unknown', start: performance.now(), end: 0, ok: false }
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(30000) })
      const bytes = new Uint8Array(await res.arrayBuffer())
      row.ok =
        res.ok && res.headers.get('content-type')?.split(';')[0] === 'image/png' && bytes[0] === 137 && bytes[1] === 80
    } catch {
    } finally {
      row.end = performance.now()
      images.push(row)
    }
  })
  const recap = recapMetrics(recaps, limit, budget),
    og = summarize(images)
  const classified = previews.length
  const distribution = Object.fromEntries([...personas].map(([name, count]) => [name, count / classified]))
  const pass =
    classified >= 500 &&
    recap.pass &&
    og.errors === 0 &&
    lateImages + lateRecaps === 0 &&
    Math.max(...Object.values(distribution)) <= 0.4
  console.log(
    JSON.stringify(
      {
        sampleSize: sample.length,
        classified,
        rpsPerRoute: rate,
        coldLimit: limit,
        coldErrorBudget: budget,
        defaultTimeZone: values['time-zone'],
        lateRecaps,
        lateImages,
        recap,
        og,
        distribution,
        pass
      },
      null,
      2
    )
  )
  if (!pass) process.exitCode = 1
}
await check()
