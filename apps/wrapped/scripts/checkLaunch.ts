import { readFile } from 'node:fs/promises'
import { setTimeout as sleep } from 'node:timers/promises'
import { parseArgs } from 'node:util'
import { getPersona, personas as personaCopy, type TPersona } from '@wrapped/lib/persona'
import { localHourClock, parseWrapped, vaultIdentitiesSchema } from '@yearn/wrapped-contract'

const { values } = parseArgs({
  options: {
    wallets: { type: 'string' },
    origin: { type: 'string' },
    'rps-per-route': { type: 'string' },
    'max-in-flight': { type: 'string', default: '8' },
    'time-zone': { type: 'string', default: 'UTC' },
    help: { type: 'boolean' }
  }
})

async function check(): Promise<void> {
  if (values.help) {
    console.log(
      'checkLaunch --wallets sample.tsv --origin https://staging.example --rps-per-route N [--max-in-flight N] [--time-zone UTC]. Each row is an address and optional IANA time zone, separated by a tab.'
    )
    return
  }
  if (!values.wallets || !values.origin) throw new Error('Provide the wallet sample and the Wrapped deployment origin.')
  const origin = new URL(values.origin).origin
  const rps = Number(values['rps-per-route'])
  const concurrency = Number(values['max-in-flight'])
  if (!Number.isFinite(rps) || rps <= 0 || !Number.isSafeInteger(concurrency) || concurrency < 1) {
    throw new Error('Provide positive RPS per route and a positive integer concurrency limit.')
  }
  const sample = (await readFile(values.wallets, 'utf8'))
    .trim()
    .split(/\r?\n/)
    .map((line) => {
      const [wallet, timeZone = values['time-zone']!] = line.trim().split(/\s+/)
      if (!wallet || !/^0x[\da-f]{40}$/i.test(wallet) || !localHourClock(timeZone))
        throw new Error('Invalid wallet or time zone in sample.')
      return { address: wallet.toLowerCase(), timeZone }
    })
  if (new Set(sample.map(({ address }) => address)).size !== sample.length)
    throw new Error('Sample must contain distinct wallets.')
  const personas = new Map<TPersona, number>()
  const measurements = { recap: [] as number[], og: [] as number[] }
  const failures = { recap: 0, og: 0, lateLaunches: 0 }
  const start = performance.now()
  const rows = sample.entries()
  async function worker(): Promise<void> {
    const row = rows.next()
    if (row.done) return
    const [index, { address, timeZone }] = row.value
    const target = start + (index * 1000) / rps
    if (performance.now() < target) await sleep(target - performance.now())
    if (performance.now() - target > 1000 / rps) failures.lateLaunches++
    const params = new URLSearchParams({ address, year: '2026', highlights: '1', story: '1', timeZone })
    const names = Object.keys(personaCopy)
    const preview = new URLSearchParams({
      card: index % 2 ? 'summary' : 'persona',
      m: 'pct',
      end: '2026-12-01',
      p: names[index % names.length]!,
      days: String(30 + (index % 300)),
      v: '4',
      c: '2'
    })
    async function measure(kind: 'og' | 'recap', url: URL): Promise<void> {
      const sent = performance.now()
      try {
        const response = await fetch(url, { signal: AbortSignal.timeout(180_000) })
        if (!response.ok) {
          await response.body?.cancel()
          throw new Error()
        }
        if (kind === 'og') {
          const image = new Uint8Array(await response.arrayBuffer())
          if (
            response.headers.get('content-type')?.split(';')[0] !== 'image/png' ||
            !image.length ||
            image[0] !== 137 ||
            image[1] !== 80
          )
            throw new Error()
        } else {
          const result = await response.json()
          const payload = parseWrapped(result.payload)
          const identities = vaultIdentitiesSchema.parse({ vaults: result.identities }).vaults
          if (
            payload.address !== address ||
            payload.source !== 'yearn-holdings' ||
            payload.activity.localHours?.timeZone !== localHourClock(timeZone)?.resolvedOptions().timeZone
          )
            throw new Error()
          const { name } = getPersona(payload, identities)
          personas.set(name, (personas.get(name) ?? 0) + 1)
        }
        measurements[kind].push(performance.now() - sent)
      } catch {
        failures[kind]++
      }
    }
    await Promise.all([
      measure('recap', new URL('/api/recap?' + params, origin)),
      measure('og', new URL('/og?' + preview, origin))
    ])
    await worker()
  }
  await Promise.all(Array.from({ length: Math.min(sample.length, concurrency) }, worker))
  const recapUnder3s = measurements.recap.filter((ms) => ms < 3000).length / sample.length
  const distribution = Object.fromEntries([...personas].map(([name, n]) => [name, n / measurements.recap.length]))
  const p95 = (ms: number[]) => ms.sort((a, b) => a - b)[Math.ceil(ms.length * 0.95) - 1] ?? null
  const pass =
    sample.length >= 500 &&
    recapUnder3s >= 0.95 &&
    Math.max(...Object.values(distribution)) <= 0.4 &&
    Object.values(failures).every((count) => count === 0)
  console.log(
    JSON.stringify(
      {
        sampleSize: sample.length,
        defaultTimeZone: values['time-zone'],
        rpsPerRoute: rps,
        failures,
        recapUnder3s,
        recapP95Ms: p95(measurements.recap),
        ogP95Ms: p95(measurements.og),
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
