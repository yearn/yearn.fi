import {
  GOVERNANCE_REWARD_CLAIMER_ABI,
  GOVERNANCE_REWARD_CLAIMER_ADDRESS,
  LIQUID_LOCKERS,
  MIGRATED_VEYFI_ABI,
  STAKED_YFI_ABI,
  STYFI_ADDRESS,
  STYFIX_ADDRESS,
  VEYFI_REWARD_DISTRIBUTOR_ADDRESS,
  YVUSDC_REWARD_ADDRESS
} from '@pages/portfolio/governance/constants'
import type { TWrappedGovernance } from '@yearn/wrapped-contract'
import { readBoundedBodyText } from '@yearn/wrapped-contract/request-body'
import { unstable_cache } from 'next/cache'
import {
  type Address,
  createPublicClient,
  erc20Abi,
  erc4626Abi,
  formatUnits,
  http,
  parseAbiItem,
  toEventSelector
} from 'viem'
import { mainnet } from 'viem/chains'
import { fetchHistoricalPrices, getChainPrefix } from './prices'

const symbols = ['stYFI', 'stYFIx', 'Migrated veYFI', ...LIQUID_LOCKERS.map((l) => l.symbol)]
const unavailable = () => null
const sum = (values: (bigint | null)[]) =>
  values.reduce<bigint | null>((a, b) => (a === null || b === null ? null : a + b), 0n)
const stamp = (ts: number) => new Date(ts * 1000).toISOString().slice(0, 10)

const MAX_GOVERNANCE_SOURCE_BYTES = 1024 * 1024
class GovernanceSourceTooLarge extends Error {}
const handleSourceFailure = (error: unknown) => {
  if (error instanceof GovernanceSourceTooLarge) throw error
  return unavailable()
}

// Cache only successfully parsed JSON, never the unchecked upstream response.
const json = unstable_cache(
  async (url: string) => {
    const response = await fetch(url, { signal: AbortSignal.timeout(8000), cache: 'no-store' })
    if (!response.ok || !response.body) throw Error('Governance source unavailable')
    const text = await readBoundedBodyText(response.body, MAX_GOVERNANCE_SOURCE_BYTES)
    if (text === null) throw new GovernanceSourceTooLarge('Governance source response exceeded 1 MiB')
    return JSON.parse(text)
  },
  ['wrapped-governance-source-v1'],
  { revalidate: 3600 }
)
function explorer(params: Record<string, string>) {
  const url = new URL('https://eth.blockscout.com/api')
  url.search = new URLSearchParams(params).toString()
  return json(url.href)
}
async function votes(wallets: Address[], start: number, end: number) {
  const data = await json('https://data.dao-ops.com/prod/dao.json')
  if (Number(data.chainId) !== 1 || !(data.block?.timestamp >= end)) throw Error('Incomplete DAO feed')
  type TProposal = {
    id: string
    status?: string
    contentBytes?: string
    votingAddress: string
    events: { type: string; account?: string; yea: string; log: { timestamp: number; transactionHash: string } }[]
  }
  function proposalTitle(content?: string): string | undefined {
    if (!content) return undefined
    try {
      const { markdown } = JSON.parse(Buffer.from(content, 'base64').toString('utf8'))
      return typeof markdown === 'string'
        ? markdown
            .match(/^#\s+(?:\[Proposal\]\s*)?(.+)$/im)?.[1]
            ?.trim()
            .slice(0, 240)
        : undefined
    } catch {
      return undefined
    }
  }
  return (data.proposals as TProposal[])
    .flatMap((p) =>
      p.events
        .filter(
          (e) =>
            e.type === 'vote' &&
            e.log.timestamp >= start &&
            e.log.timestamp <= end &&
            wallets.some((w) => w === e.account?.toLowerCase())
        )
        .map((e) => ({
          proposal: p.id,
          title: proposalTitle(p.contentBytes),
          status: p.status,
          deployment: p.votingAddress,
          wallet: e.account!,
          timestamp: e.log.timestamp,
          yesPct: Number(e.yea) / 100,
          tx: e.log.transactionHash
        }))
    )
    .sort((a, b) => b.timestamp - a.timestamp)
}

export async function getWrappedGovernance(
  addresses: string[],
  start: number,
  end: number
): Promise<TWrappedGovernance | undefined> {
  const rpc = process.env.RPC_URI_FOR_1 || process.env.NEXT_PUBLIC_RPC_URI_FOR_1
  if (!rpc) throw Error('Missing governance RPC')
  const client = createPublicClient({
    chain: mainnet,
    transport: http(rpc, { retryCount: 0, timeout: 10000 }),
    batch: { multicall: true }
  })
  // Ethereum slots are twelve seconds apart. Skipped slots leave gaps, so bracket
  // the timestamp and verify the adjacent block numbers before choosing a cutoff.
  const head = await client.getBlock()
  async function blockAt(timestamp: number) {
    const target = BigInt(timestamp)
    if (head.timestamp < target) throw Error('Governance RPC has not reached cutoff')
    if (head.timestamp === target) return head.number
    async function find(low: bigint, high: bigint, estimate: bigint): Promise<bigint> {
      if (high - low === 1n) return low
      const number = estimate <= low ? low + 1n : estimate >= high ? high - 1n : estimate
      const block = await client.getBlock({ blockNumber: number })
      if (block.timestamp === target) return number
      const distance = (target - block.timestamp) / 12n
      return block.timestamp < target
        ? find(number, high, number + (distance || 1n))
        : find(low, number, number + (distance || -1n))
    }
    return find(0n, head.number, head.number - (head.timestamp - target) / 12n)
  }
  const wallets = [...new Set(addresses.map((a) => a.toLowerCase() as Address))]
  async function balances(blockNumber: bigint) {
    // Before a contract was deployed its position was zero. RPC errors still propagate.
    const code = new Map<Address, Promise<boolean>>()
    const position = (address: Address, read: Promise<bigint>) =>
      read.catch(async (error) => {
        const deployed = code.get(address) ?? client.getCode({ address, blockNumber }).then(Boolean)
        code.set(address, deployed)
        if (await deployed) throw error
        return 0n
      })
    const accounts = await Promise.all(
      wallets.map(async (account) => {
        const balance = (address: Address) =>
          client.readContract({ address, abi: erc20Abi, functionName: 'balanceOf', args: [account], blockNumber })
        const stake = async (address: Address) => {
          const [active, stream] = await Promise.all([
            balance(address),
            client.readContract({ address, abi: STAKED_YFI_ABI, functionName: 'streams', args: [account], blockNumber })
          ])
          return active + stream[1] - stream[2]
        }
        const migrated = async () => {
          const common = {
            address: VEYFI_REWARD_DISTRIBUTOR_ADDRESS,
            abi: MIGRATED_VEYFI_ABI,
            args: [account] as const,
            blockNumber
          }
          const [claimed, lock] = await Promise.all([
            client.readContract({ ...common, functionName: 'last_claimed' }),
            client.readContract({ ...common, functionName: 'locks' })
          ])
          return claimed > 0n ? lock[0] : 0n
        }
        return Promise.all(
          [
            position(STYFI_ADDRESS, stake(STYFI_ADDRESS)),
            position(STYFIX_ADDRESS, stake(STYFIX_ADDRESS)),
            position(VEYFI_REWARD_DISTRIBUTOR_ADDRESS, migrated()),
            ...LIQUID_LOCKERS.map(async (locker) => {
              const [liquid, staked] = await Promise.all([
                position(locker.token, balance(locker.token)),
                position(locker.depositor, stake(locker.depositor))
              ])
              return liquid + staked * locker.scale
            })
          ].map((p) => p.catch(unavailable))
        )
      })
    )
    return {
      held: accounts.some((account) => account.some((v) => v !== null && v > 0n)),
      values: symbols.map((_, i) => sum(accounts.map((a) => a[i] ?? null)))
    }
  }
  const last = await blockAt(end)
  const { held, values: closing } = await balances(last)
  if (!held) {
    if (closing.some((v) => v === null)) throw Error('Incomplete governance eligibility')
    return undefined
  }
  async function earnings() {
    const opening = await blockAt(start - 1)
    const decimals = await client.readContract({
      address: YVUSDC_REWARD_ADDRESS,
      abi: erc20Abi,
      functionName: 'decimals',
      blockNumber: last
    })
    const openingCode = await client.getCode({ address: GOVERNANCE_REWARD_CLAIMER_ADDRESS, blockNumber: opening })
    const amounts = await Promise.all(
      wallets.map(async (account) => {
        const pending = async (blockNumber: bigint) =>
          (
            await client.simulateContract({
              address: GOVERNANCE_REWARD_CLAIMER_ADDRESS,
              abi: GOVERNANCE_REWARD_CLAIMER_ABI,
              functionName: 'claim',
              args: [],
              account,
              blockNumber
            })
          ).result
        async function claimed() {
          const event = parseAbiItem('event Claim(address indexed account, uint256 rewards)')
          try {
            const logs = await client.getLogs({
              address: GOVERNANCE_REWARD_CLAIMER_ADDRESS,
              event,
              args: { account },
              fromBlock: opening + 1n,
              toBlock: last,
              strict: true
            })
            return logs.reduce((total, log) => total + log.args.rewards, 0n)
          } catch {
            // Some archive providers cap eth_getLogs block ranges.
            const logs = await explorer({
              module: 'logs',
              action: 'getLogs',
              address: GOVERNANCE_REWARD_CLAIMER_ADDRESS,
              fromBlock: String(opening + 1n),
              toBlock: String(last),
              topic0: toEventSelector('Claim(address,uint256)'),
              topic0_1_opr: 'and',
              topic1: '0x' + account.slice(2).padStart(64, '0')
            })
            if (
              !Array.isArray(logs.result) ||
              logs.result.length >= 1000 ||
              (logs.status !== '1' && logs.message !== 'No logs found')
            )
              throw Error('Incomplete claims')
            return (logs.result as { data: string }[]).reduce((total, log) => total + BigInt(log.data), 0n)
          }
        }
        const [before, after, paid] = await Promise.all([openingCode ? pending(opening) : 0n, pending(last), claimed()])
        // Claims consume previously accrued rewards first. Attribute only this year's earnings.
        const claimedThisYear = paid > before ? paid - before : 0n
        const earned = paid + after - before
        if (earned < claimedThisYear) throw Error('Inconsistent governance reward history')
        return { claimed: claimedThisYear, unclaimed: earned - claimedThisYear }
      })
    )
    const claimed = amounts.reduce((total, account) => total + account.claimed, 0n)
    const unclaimed = amounts.reduce((total, account) => total + account.unclaimed, 0n)
    const tokens = (raw: bigint) => Number(formatUnits(raw, decimals))
    return { total: tokens(claimed + unclaimed), breakdown: { claimed: tokens(claimed), unclaimed: tokens(unclaimed) } }
  }
  async function rewardSharePriceUsd() {
    const usdc = '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48'
    const tokens = [YVUSDC_REWARD_ADDRESS, usdc].map((address) => ({ chainId: 1, address }))
    const prices = await fetchHistoricalPrices(tokens, [end])
    const price = (address: string) => prices.get(getChainPrefix(1) + ':' + address.toLowerCase())?.get(end) ?? 0
    const direct = price(YVUSDC_REWARD_ADDRESS)
    if (direct > 0) return direct
    if (price(usdc) <= 0) return null
    // USDC-1 and its underlying USDC both use six decimals.
    const assets = await client.readContract({
      address: YVUSDC_REWARD_ADDRESS,
      abi: erc4626Abi,
      functionName: 'convertToAssets',
      args: [1_000_000n],
      blockNumber: last
    })
    return assets > 0n ? Number(formatUnits(assets, 6)) * price(usdc) : null
  }
  const [snapshots, rewards, ballots, sharePrice] = await Promise.all([
    Promise.all(
      Array.from({ length: new Date(end * 1000).getUTCMonth() + 1 }, async (_, i) => {
        const ts = Math.min(end, Date.UTC(new Date(start * 1000).getUTCFullYear(), i + 1, 1) / 1000 - 1)
        const values =
          ts === end
            ? closing
            : await blockAt(ts)
                .then(balances)
                .then((result) => result.values)
                .catch(() => symbols.map(() => null))
        return { date: stamp(ts), values: values.map((v) => (v === null ? null : Number(formatUnits(v, 18)))) }
      })
    ),
    earnings().catch(handleSourceFailure),
    votes(wallets, start, end).catch(handleSourceFailure),
    rewardSharePriceUsd().catch(unavailable)
  ])
  return {
    symbols,
    snapshots,
    rewards: rewards?.total ?? null,
    rewardBreakdown: rewards?.breakdown,
    rewardSharePriceUsd: sharePrice,
    ballots
  }
}
