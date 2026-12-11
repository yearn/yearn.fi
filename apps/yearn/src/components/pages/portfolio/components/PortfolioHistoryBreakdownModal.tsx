import { Dialog, Transition, TransitionChild } from '@headlessui/react'
import { usePlausible } from '@hooks/usePlausible'
import { useSettledWalletBreakdowns } from '@pages/portfolio/hooks/useSavedWalletPortfolio'
import type { TPortfolioHistoryDenomination } from '@pages/portfolio/types/api'
import { combineChartWalletBreakdowns, type TChartBreakdownPoint } from '@pages/portfolio/utils/savedWalletPortfolio'
import { getVaultChainID, getVaultName, getVaultSymbol, getVaultToken } from '@pages/vaults/domain/kongVaultSelectors'
import { formatChartTooltipDate } from '@pages/vaults/utils/charts'
import { getVaultPrimaryLogoSrc } from '@pages/vaults/utils/vaultLogo'
import { TokenLogo } from '@shared/components/TokenLogo'
import { useYearn } from '@shared/contexts/useYearn'
import { IconClose } from '@shared/icons/IconClose'
import { IconSpinner } from '@shared/icons/IconSpinner'
import { formatAmount, formatUSD, SUPPORTED_NETWORKS, toAddress, truncateHex } from '@shared/utils'
import { PLAUSIBLE_EVENTS } from '@shared/utils/plausible'
import Link from 'next/link'
import type { ReactElement } from 'react'
import { Fragment, useEffect } from 'react'
import { env } from '@/env'

type TPortfolioHistoryBreakdownModalProps = {
  point: TChartBreakdownPoint
  latestSettledDate?: string
  isBundle: boolean
  isOpen: boolean
  onClose: () => void
}

function formatValue(value: number | null, denomination: TPortfolioHistoryDenomination): string {
  if (value === null) return 'Unavailable'
  return denomination === 'eth' ? `${formatAmount(value, 2, 4)} ETH` : formatUSD(value)
}

function WalletContributions({
  wallets,
  denomination
}: {
  wallets: { address: string; value: number | null; coverage?: string }[]
  denomination: TPortfolioHistoryDenomination
}): ReactElement {
  return (
    <dl className="divide-y divide-border text-sm">
      {wallets.map(({ address, value, coverage }) => (
        <div key={address} className="flex items-center justify-between gap-2 py-1.5">
          <dt className="font-mono" title={address}>
            {truncateHex(address, 6)}
          </dt>
          <dd className="text-right">
            {formatValue(value, denomination)}
            {coverage === 'partial' ? <span className="ml-2 text-xs text-text-secondary">Partial</span> : null}
          </dd>
        </div>
      ))}
    </dl>
  )
}

function PortfolioHistoryBreakdownContent({
  point,
  latestSettledDate,
  isBundle,
  onClose
}: Omit<TPortfolioHistoryBreakdownModalProps, 'isOpen'>): ReactElement {
  const trackEvent = usePlausible()
  const { allVaults } = useYearn()
  const { date, denomination, wallets } = point
  const addresses = wallets
    .filter(({ value, coverage }) => value !== null && (value > 0 || coverage === 'partial'))
    .map(({ address }) => address)
  const queries = useSettledWalletBreakdowns(addresses, date, latestSettledDate, denomination)
  const { rows, hasMismatch } = combineChartWalletBreakdowns(
    point,
    queries.map(({ data }) => data)
  )
  const failed = queries.filter(({ isError }) => isError)
  const loading = queries.some(({ isPending }) => isPending)
  const isPartial = wallets.some(({ coverage }) => coverage !== 'complete')

  return (
    <>
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <Dialog.Title className="text-lg font-semibold text-text-primary sm:text-xl">
            {`Vault breakdown on ${formatChartTooltipDate(date)} UTC`}
          </Dialog.Title>
          <p className="mt-1 text-sm text-text-secondary">
            {`${isPartial ? 'Partial balance' : 'Balance'} · ${formatValue(point.value, denomination)}`}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="inline-flex size-8 shrink-0 items-center justify-center rounded-full border border-transparent text-text-secondary hover:border-border hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-neutral-300"
          aria-label="Close holdings breakdown"
        >
          <IconClose />
        </button>
      </div>

      <div className="mt-4 flex max-h-[70vh] flex-col gap-3 overflow-y-auto overscroll-contain pr-1">
        {isBundle ? (
          <section
            aria-label="Wallet contributions"
            className="rounded-2xl border border-border bg-surface-secondary px-4 py-3"
          >
            <h3 className="font-medium">Wallet contributions</h3>
            <WalletContributions wallets={wallets} denomination={denomination} />
          </section>
        ) : null}
        {loading ? (
          <div role="status" className="flex items-center justify-center gap-2 py-6 text-sm text-text-secondary">
            <IconSpinner className="size-5 animate-spin" />
            Loading vault positions…
          </div>
        ) : null}
        {failed.length > 0 || hasMismatch ? (
          <div
            role="status"
            className="rounded-2xl border border-border bg-surface-secondary px-4 py-3 text-sm text-text-secondary"
          >
            {hasMismatch
              ? 'Some vault values have changed since this chart point loaded. Reload the chart to see their current breakdown.'
              : 'Some vault positions could not be loaded for this date.'}
            {failed.length > 0 ? (
              <button
                type="button"
                className="ml-2 underline"
                onClick={() => failed.forEach(({ refetch }) => void refetch())}
              >
                Retry
              </button>
            ) : null}
          </div>
        ) : null}
        {rows.map((row) => {
          const address = toAddress(row.vaultAddress)
          const vault = allVaults[address]
          const catalogVault = vault && getVaultChainID(vault) === row.chainId ? vault : undefined
          const name = catalogVault ? getVaultName(catalogVault) : (row.symbol ?? address)
          const symbol = catalogVault ? getVaultSymbol(catalogVault) : (row.symbol ?? 'Unknown')
          const logo = catalogVault ? getVaultPrimaryLogoSrc(catalogVault) : undefined
          const tokenAddress = catalogVault ? getVaultToken(catalogVault).address : address
          const fallbackLogo = `${env.NEXT_PUBLIC_BASE_YEARN_ASSETS_URI}/tokens/${row.chainId}/${tokenAddress.toLowerCase()}/logo-128.png`
          const chainName = SUPPORTED_NETWORKS.find(({ id }) => id === row.chainId)?.name ?? `Chain ${row.chainId}`
          const incomplete = row.wallets.some(({ value }) => value === null)

          return (
            <div
              key={`${row.chainId}:${address}`}
              className="rounded-2xl border border-border bg-surface-secondary px-4 py-3"
            >
              <div className="flex items-center gap-3">
                <TokenLogo
                  src={logo ?? fallbackLogo}
                  altSrc={logo ? fallbackLogo : undefined}
                  tokenSymbol={symbol}
                  tokenName={name}
                  chainId={row.chainId}
                  width={40}
                  height={40}
                />
                <div className="min-w-0 flex-1">
                  <Link
                    href={`/vaults/${row.chainId}/${address}`}
                    className="block truncate text-sm font-medium text-text-primary transition-colors hover:text-accent-500 sm:text-base"
                    onClick={() => {
                      trackEvent(PLAUSIBLE_EVENTS.PORTFOLIO_HISTORY_BREAKDOWN_OPEN_VAULT, {
                        props: { chainID: String(row.chainId), status: incomplete ? 'partial' : 'ok' }
                      })
                      onClose()
                    }}
                  >
                    {name}
                  </Link>
                  <p className="mt-1 text-xs text-text-secondary">{`${symbol} · ${chainName}`}</p>
                </div>
                <div className="shrink-0 text-right">
                  <p className="text-sm font-semibold sm:text-base">{formatValue(row.value, denomination)}</p>
                  {incomplete && row.value !== null ? <p className="text-xs text-text-secondary">Partial</p> : null}
                </div>
              </div>
              {isBundle ? (
                <details className="mt-2 border-t border-border pt-2">
                  <summary className="cursor-pointer text-xs text-text-secondary">By wallet</summary>
                  <WalletContributions wallets={row.wallets} denomination={denomination} />
                </details>
              ) : null}
            </div>
          )
        })}
        {!loading && !failed.length && !hasMismatch && rows.length === 0 ? (
          <p className="py-6 text-center text-sm text-text-secondary">
            {isPartial ? 'No vault positions could be valued for this date.' : 'No vault positions for this date.'}
          </p>
        ) : null}
      </div>
    </>
  )
}

export function PortfolioHistoryBreakdownModal({
  point,
  latestSettledDate,
  isBundle,
  isOpen,
  onClose
}: TPortfolioHistoryBreakdownModalProps): ReactElement {
  useEffect(() => {
    if (!isOpen) {
      return
    }

    const root = document.documentElement
    const body = document.body
    const previousBodyOverflow = body.style.overflow
    const previousBodyPaddingRight = body.style.paddingRight
    const previousRootOverflow = root.style.getPropertyValue('overflow')
    const previousRootOverflowPriority = root.style.getPropertyPriority('overflow')
    const previousRootPaddingRight = root.style.getPropertyValue('padding-right')
    const previousRootPaddingRightPriority = root.style.getPropertyPriority('padding-right')
    const scrollBarWidth = window.innerWidth - root.clientWidth

    root.style.setProperty('overflow', 'hidden', 'important')
    body.style.overflow = 'hidden'
    if (scrollBarWidth > 0) {
      body.style.paddingRight = `${scrollBarWidth}px`
      root.style.setProperty('padding-right', `${scrollBarWidth}px`, 'important')
    }

    return () => {
      body.style.overflow = previousBodyOverflow
      body.style.paddingRight = previousBodyPaddingRight
      if (previousRootOverflow) {
        root.style.setProperty('overflow', previousRootOverflow, previousRootOverflowPriority)
      } else {
        root.style.removeProperty('overflow')
      }
      if (previousRootPaddingRight) {
        root.style.setProperty('padding-right', previousRootPaddingRight, previousRootPaddingRightPriority)
      } else {
        root.style.removeProperty('padding-right')
      }
    }
  }, [isOpen])

  return (
    <Transition show={isOpen} as={Fragment}>
      <Dialog as={'div'} className={'relative z-[110]'} onClose={onClose}>
        <TransitionChild
          as={Fragment}
          enter={'duration-200 ease-out'}
          enterFrom={'opacity-0'}
          enterTo={'opacity-100'}
          leave={'duration-150 ease-in'}
          leaveFrom={'opacity-100'}
          leaveTo={'opacity-0'}
        >
          <div className={'fixed inset-0 bg-black/45'} />
        </TransitionChild>

        <div className={'fixed inset-0 overflow-y-auto overscroll-contain'}>
          <div className={'flex min-h-full items-center justify-center p-3 sm:p-6'}>
            <TransitionChild
              as={Fragment}
              enter={'duration-200 ease-out'}
              enterFrom={'opacity-0 scale-95'}
              enterTo={'opacity-100 scale-100'}
              leave={'duration-150 ease-in'}
              leaveFrom={'opacity-100 scale-100'}
              leaveTo={'opacity-0 scale-95'}
            >
              <Dialog.Panel
                className={
                  'w-full max-w-3xl rounded-3xl border border-border bg-surface p-5 text-text-primary shadow-lg sm:p-6'
                }
              >
                <PortfolioHistoryBreakdownContent
                  point={point}
                  latestSettledDate={latestSettledDate}
                  isBundle={isBundle}
                  onClose={onClose}
                />
              </Dialog.Panel>
            </TransitionChild>
          </div>
        </div>
      </Dialog>
    </Transition>
  )
}
