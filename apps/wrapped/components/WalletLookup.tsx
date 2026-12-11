'use client'

import { useMutation } from '@tanstack/react-query'
import { resolveEnsAddress } from '@yearn/wallet-ui/ens'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { usePublicClient } from 'wagmi'

export function WalletLookup({
  onSelect,
  inputId = 'address-input',
  placeholder = '0x… or yourname.eth'
}: {
  onSelect?: () => void
  inputId?: string
  placeholder?: string
}) {
  const router = useRouter()
  const [input, setInput] = useState('')
  const client = usePublicClient()
  const resolve = useMutation({
    mutationFn: async (value: string) => {
      if (/^0x[a-fA-F0-9]{40}$/.test(value)) return { address: value, name: '' }
      if (!value.includes('.') || !client) throw new Error('Enter a wallet address or ENS name.')
      const resolved = await resolveEnsAddress(client, value).catch(() => {
        throw new Error('ENS is temporarily unavailable. Try a wallet address.')
      })
      if (!resolved.address) throw new Error('No wallet address was found for this ENS name.')
      return { address: resolved.address, name: resolved.name }
    },
    onSuccess: (result) => {
      onSelect?.()
      router.push(
        `/?address=${encodeURIComponent(result.address)}${result.name ? `&name=${encodeURIComponent(result.name)}` : ''}`
      )
    }
  })
  return (
    <>
      <form
        className="wallet-lookup"
        onSubmit={(event) => {
          event.preventDefault()
          resolve.mutate(input.trim())
        }}
      >
        <label className="sr-only" htmlFor={inputId}>
          Wallet address or ENS name
        </label>
        <input
          id={inputId}
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          placeholder={placeholder}
          value={input}
          onChange={(event) => {
            setInput(event.target.value)
            resolve.reset()
          }}
          disabled={resolve.isPending}
          maxLength={255}
        />
        <button type="submit" aria-label="Replay this wallet's year" disabled={!input.trim() || resolve.isPending}>
          ↗
        </button>
      </form>
      {(resolve.isPending || resolve.error) && (
        <p className="entry-status" role="status">
          {resolve.error?.message ?? 'Finding your wallet…'}
        </p>
      )}
    </>
  )
}
