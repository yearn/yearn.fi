import { resolveEnsAddress } from '@yearn/wallet-ui/ens'
import { createPublicClient, http } from 'viem'
import { mainnet } from 'viem/chains'

export async function verifyShareEnsName(name: string, wallet: string, signal: AbortSignal): Promise<boolean> {
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(5000)])
  const client = createPublicClient({
    chain: mainnet,
    // A public share request may only reach the configured Ethereum RPC.
    ccipRead: false,
    transport: http(process.env.NEXT_PUBLIC_RPC_URI_FOR_1 ?? 'https://ethereum-rpc.publicnode.com', {
      retryCount: 0,
      timeout: 5000,
      fetchOptions: { signal: deadline, redirect: 'error' }
    })
  })
  const { address } = await resolveEnsAddress(client, name)
  return address?.toLowerCase() === wallet.toLowerCase()
}
