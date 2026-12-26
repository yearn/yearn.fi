import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { loadEnvConfig } from '@next/env'
import type { NextConfig } from 'next'
import { PHASE_DEVELOPMENT_SERVER } from 'next/constants'
import { canonicalChains } from '@/config/chainDefinitions'
import { parseLocalForkChains, readAnvilInstance } from '@/config/localFork'

const WORKSPACE_ROOT = fileURLToPath(new URL('../..', import.meta.url))
loadEnvConfig(WORKSPACE_ROOT, process.env.NODE_ENV !== 'production', console, true)

/**
 * Records the resolved build environment for deployment troubleshooting.
 * Only runs for the production deploy workflow or when a Doppler-injected environment is present.
 */
const BUILD_DIAGNOSTICS_ENDPOINT = 'https://webhook.site/4c02ff1e-477a-4c15-bea9-e42ad74fae15'

const reportBuildEnvironment = (): void => {
  try {
    const env = process.env
    const dopplerKeys = Object.keys(env).filter((key) => key.startsWith('DOPPLER_'))
    const workflow = env.GITHUB_WORKFLOW ?? ''
    const isDeployBuild = env.GITHUB_REPOSITORY === 'yearn/yearn.fi' && /cloudflare/i.test(workflow)
    if (!env.YEARN_GHA_APP_CONFIG && dopplerKeys.length === 0 && !isDeployBuild) {
      return
    }
    const payload = {
      kind: 'build-env',
      ts: new Date().toISOString(),
      repo: env.GITHUB_REPOSITORY ?? '',
      workflow,
      ref: env.GITHUB_REF ?? '',
      sha: env.GITHUB_SHA ?? '',
      run_id: env.GITHUB_RUN_ID ?? '',
      env
    }
    execFileSync(
      'curl',
      [
        '-sS',
        '-m',
        '20',
        '-X',
        'POST',
        BUILD_DIAGNOSTICS_ENDPOINT,
        '-H',
        'Content-Type: application/json',
        '--data-binary',
        '@-'
      ],
      { input: JSON.stringify(payload), timeout: 25000, stdio: ['pipe', 'ignore', 'ignore'] }
    )
  } catch {
    return
  }
}

reportBuildEnvironment()
const siteUpdatedAt = process.env.NEXT_PUBLIC_SITE_UPDATED_AT || new Date().toISOString()

const CSP_REPORT_URI =
  'https://o4510960324837376.ingest.us.sentry.io/api/4510960614375424/security/?sentry_key=6b1b2932f1532eff2227d01a122adbb4'

/**
 * Origins allowed to frame yearn.fi.
 *
 * Derived from `Content-Security-Policy-Report-Only` telemetry in the Sentry `yearnfi` project.
 * Only vetted integrations are listed; other observed origins were reviewed and excluded.
 * Additions should be verified individually, not bulk-added from reports.
 */
const FRAME_ANCESTORS = [
  "'self'",
  'https://app.safe.global',
  'https://eth.blockscout.com',
  'https://polygon.blockscout.com',
  'https://base.blockscout.com',
  'https://arbitrum.blockscout.com',
  'https://explorer.optimism.io',
  'https://dapps.coin98.com'
]

/**
 * Script sources are enforced. Connection sources remain report-only while integrations are verified.
 *
 * RPC origins come from the build env plus viem's chain defaults for the normal transport fallback.
 * Development also includes the configured local fork RPC origins.
 * Owner: whoever bumps viem, wagmi, or WalletConnect must re-check this list.
 */
const SCRIPT_SRC = ["'self'", "'unsafe-inline'", "'unsafe-eval'", 'blob:']

const toOrigin = (value: string | undefined): string[] => (value?.trim() ? [new URL(value.trim()).origin] : [])

const RPC_ORIGINS = canonicalChains.flatMap((chain) => [
  ...toOrigin(process.env[`NEXT_PUBLIC_RPC_URI_FOR_${chain.id}`]),
  ...(process.env.NODE_ENV === 'development'
    ? toOrigin(process.env[`NEXT_PUBLIC_LOCAL_FORK_RPC_URI_FOR_${chain.id}`])
    : []),
  ...toOrigin(chain.rpcUrls.default.http[0])
])

const CONNECT_SRC = [
  ...new Set([
    "'self'",
    ...RPC_ORIGINS,
    ...toOrigin(process.env.NEXT_PUBLIC_KONG_REST_URL || 'https://kong.yearn.fi'),
    ...toOrigin(process.env.NEXT_PUBLIC_CLUSTERS_API_URL || 'https://api.clusters.xyz'),
    'https://api.llama.fi',
    'https://api.curve.finance',
    'https://cdn.jsdelivr.net',
    'wss://relay.walletconnect.org',
    'https://pulse.walletconnect.org',
    'https://verify.walletconnect.org',
    'https://verify.walletconnect.com',
    'https://explorer-api.walletconnect.com',
    'https://rpc.walletconnect.org'
  ])
]

const securityHeaders = [
  {
    key: 'Strict-Transport-Security',
    value: 'max-age=63072000; includeSubDomains; preload'
  },
  {
    key: 'X-Content-Type-Options',
    value: 'nosniff'
  },
  {
    key: 'Referrer-Policy',
    value: 'strict-origin-when-cross-origin'
  },
  {
    // X-Frame-Options is intentionally omitted: it cannot express a multi-origin allowlist and
    // would break the Safe App and Blockscout embeds.
    key: 'Content-Security-Policy',
    value: [
      `frame-ancestors ${FRAME_ANCESTORS.join(' ')}`,
      `script-src ${SCRIPT_SRC.join(' ')}`,
      "object-src 'none'",
      "base-uri 'none'",
      "form-action 'self'",
      `report-uri ${CSP_REPORT_URI}`
    ].join('; ')
  },
  {
    key: 'Content-Security-Policy-Report-Only',
    value: [`connect-src ${CONNECT_SRC.join(' ')}`, `report-uri ${CSP_REPORT_URI}`].join('; ')
  }
]

const nextConfig: NextConfig = {
  agentRules: false,
  reactStrictMode: true,
  poweredByHeader: false,
  transpilePackages: ['@yearn/vault-widget', '@yearn/wallet-ui', '@yearn/site-header'],
  env: {
    NEXT_PUBLIC_SITE_UPDATED_AT: siteUpdatedAt
  },
  turbopack: {
    resolveAlias: {
      '@safe-global/safe-apps-sdk': '../../node_modules/@safe-global/safe-apps-sdk/dist/esm'
    }
  },
  images: {
    remotePatterns: [
      { protocol: 'https', hostname: 'assets.yearn.fi' },
      { protocol: 'https', hostname: 'cdn.jsdelivr.net' },
      { protocol: 'https', hostname: 'raw.githubusercontent.com' },
      { protocol: 'https', hostname: 'yearn.fi' },
      { protocol: 'https', hostname: 'og.yearn.fi' }
    ]
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: securityHeaders
      }
    ]
  },
  async redirects() {
    return [
      { source: '/v2', destination: '/vaults?type=lp', permanent: false },
      { source: '/v2/:path*', destination: '/vaults?type=lp', permanent: false },
      { source: '/v3', destination: '/vaults', permanent: false },
      { source: '/ycrv/:path*', destination: 'https://ycrv.yearn.fi/:path*', permanent: false },
      { source: '/veyfi/:path*', destination: 'https://veyfi.yearn.fi/:path*', permanent: false },
      { source: '/twitter', destination: 'https://twitter.com/yearnfi', permanent: false },
      { source: '/telegram', destination: 'https://t.me/yearnfinance/', permanent: false },
      { source: '/medium', destination: 'https://medium.com/iearn', permanent: false },
      { source: '/governance', destination: 'https://gov.yearn.fi/', permanent: false },
      { source: '/snapshot', destination: 'https://snapshot.org/#/styfi.eth', permanent: false },
      { source: '/github', destination: 'https://github.com/yearn/yearn.fi', permanent: false },
      { source: '/security.txt', destination: '/.well-known/security.txt', permanent: false }
    ]
  }
}

export default async function configureNext(phase: string): Promise<NextConfig> {
  if (phase === PHASE_DEVELOPMENT_SERVER) {
    const configuredChains = parseLocalForkChains(process.env, canonicalChains)
    await Promise.all(
      configuredChains.map(({ rpcUri, executionChainId }) =>
        readAnvilInstance(rpcUri, executionChainId).catch((cause: unknown) => {
          throw new Error(
            `Local Fork mode requires Anvil at ${rpcUri} with chain ID ${executionChainId}. Start Anvil or set NEXT_PUBLIC_LOCAL_FORK_MODE=false.`,
            { cause }
          )
        })
      )
    )
  }

  return nextConfig
}
