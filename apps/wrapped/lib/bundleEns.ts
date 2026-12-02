import { resolveEnsName } from '@yearn/wallet-ui/ens'
import type { Address } from 'viem'

export async function resolveBundleEnsName(client: Parameters<typeof resolveEnsName>[0], wallets: Address[]) {
  // The greeting should still load when the ENS provider is slow or unavailable.
  const timeout = Promise.withResolvers<undefined>()
  const timer = setTimeout(() => timeout.resolve(undefined), 5_000)
  try {
    const names = await Promise.race([
      Promise.all(wallets.map((wallet) => resolveEnsName(client, wallet))),
      timeout.promise
    ])
    const verifiedNames = names?.filter((name) => name !== null)
    return verifiedNames?.length === 1 ? verifiedNames[0] : undefined
  } catch {
    return undefined
  } finally {
    clearTimeout(timer)
  }
}
