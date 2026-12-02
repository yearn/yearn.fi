import { asCard, displayMode, safeEns } from '@wrapped/lib/share'
import { resolveEnsAddress, resolveEnsName } from '@yearn/wallet-ui/ens'
import { type Address, createPublicClient, http, isAddress } from 'viem'
import { mainnet } from 'viem/chains'

const client = createPublicClient({
  chain: mainnet,
  transport: http(process.env.NEXT_PUBLIC_RPC_URI_FOR_1 ?? 'https://ethereum-rpc.publicnode.com', {
    timeout: 3500,
    retryCount: 0
  })
})
export async function addressForSubject(subject: string) {
  if (isAddress(subject, { strict: false })) return subject.toLowerCase()
  if (!safeEns(subject)) return null
  return (await resolveEnsAddress(client, subject)).address
}
export async function checkedName(params: URLSearchParams) {
  const address = params.get('address')
  if (params.get('ens') !== '1' || !address || !isAddress(address, { strict: false })) return undefined
  const result = await resolveEnsName(client, address as Address).catch(() => null)
  return result && safeEns(result) ? result : undefined
}
export function publicParams(input: URLSearchParams) {
  const mode = displayMode(input.get('m'))
  const output = new URLSearchParams({ card: asCard(input.get('card')), m: mode })
  const keys = [
    'end',
    'coverage',
    'neutral',
    'v',
    'c',
    'k',
    'p',
    't',
    'days',
    'vault',
    'go',
    'month',
    'hour',
    'moves',
    ...(mode === 'usd' ? ['usd'] : []),
    ...(mode !== 'hidden' ? ['pct'] : [])
  ]
  keys.forEach((k) => {
    input
      .getAll(k)
      .slice(0, k === 't' ? 2 : 1)
      .forEach((v) => {
        if (v.length <= 64) output.append(k, v)
      })
  })
  return output
}
