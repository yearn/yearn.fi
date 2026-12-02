# Yearn Wrapped

A read-only 2026 wallet recap in Next.js, React and TypeScript. Connect a wallet or enter an address/ENS name, navigate a conditional story deck with vertical scroll gestures, right-side progress dots, arrow keys or swipes, and save/copy/share individual cards as PNGs. The explicit demo uses fictional data; failed wallet requests never fall back to it.

## Run

From the workspace root:

```sh
bun install --frozen-lockfile
cp apps/wrapped/.env.example apps/wrapped/.env.local
bun run dev                    # main app and holdings backend, localhost:3000
bun run dev:wrapped             # second terminal, localhost:3006
bun run build:wrapped -- --webpack
bun run preview:wrapped
bun run tslint:wrapped
bun run test:wrapped
```

The main app loads root environment configuration. Its existing `ENVIO_GRAPHQL_URL`, optional Envio password, yearn-prices credentials and optional holdings Redis configuration apply unchanged. Wrapped itself needs no Envio/pricing credentials. `YEARN_HOLDINGS_URL` is a server-only base URL for a Yearn deployment containing this branch's `/api/holdings/wrapped` route. The default is `https://yearn.fi`; deploy the main backend change before pointing a separately hosted Wrapped app at production. The app makes no cross-app source imports.

Injected wallets work without WalletConnect configuration. For WalletConnect, provide an app-specific project ID and allowed domain. ENS uses the configured Ethereum RPC through Viem. It tries the universal resolver first, then the resolver registered for the exact name when a legacy Ethereum address record is missed. Registry ownership is never substituted for an address record; RPC failures remain distinct from missing records. Connecting only supplies an address; no signature or transaction is requested.

## Data and meaning

The main Yearn server adds a small recap adapter around its existing settled holdings context and protocol-return history. It reuses normalized V2/V3 events, staking-family mappings, hidden-vault filtering, Kong PPS, yearn-prices historical prices and the existing event/result caches and request limits. Wrapped does not implement a second indexer, pricing collector or yield engine. Both apps validate the version-2 response with `@yearn/wrapped-contract`.

The portfolio growth chart shows cumulative 2026 vault earnings in USD. It starts at zero at the year boundary, values realized yield at exit, and values yield on remaining shares at the observation date. The by-vault view uses the same earnings series. Partial observations include the vaults with available values. A day with no valuation stays blank.

The holdings timeline supplies positive holding spans, longest streak, still-held vaults and chain counts. Flow counts are indexed events, not unique transactions, and omit direct staking deposit/withdrawal events. Self transfers net at the same timestamp. Raw share amounts remain `bigint` inside the existing engine and are never serialized as unsafe JavaScript numbers.

Incomplete metadata/share histories suppress rankings that require complete comparisons. The response carries explicit coverage reasons. Unsupported years, no indexed history, unavailable upstreams and invalid addresses remain separate HTTP outcomes. Wallet responses use private/no-store headers. No new process-local cache, queue or disk cache is introduced; upstream coordination stays with the main site.

Withdrawal counterfactuals, cohort comparisons and independent market-price collection are outside this recap. Those require separately defined and validated data. The original prototype's Three.js dependency is not required for this version: the official symbol uses CSS perspective/motion with a static reduced-motion state. Existing Yearn fonts and lockup are retained.

## Cards and sharing

The deck contains up to nine cards. The greeting uses reverse-verified ENS or a shortened wallet address. A wallet with no activity or holdings gets a three-card introduction. Errors from the holdings service offer a retry. Persona selection uses the actual period length, complete streaks, local activity hours, and known underlying assets.

The Share sheet defaults to Percent only. Dollars and Hidden are also available. The app renders square and vertical PNGs locally and remembers the format. A single-wallet link uses `/r/{address-or-ens}/{card}`. A bundle exports only its summary image. The deck URL keeps the active card and any local bundle fragment during navigation.

Link previews use URL parameters. When someone shares, Wrapped includes only the fields for that card and display mode. Anyone with the URL can read and edit those highlights. Metadata and the 1200×630 OG route read those parameters independently of the private recap service. A plain link without a snapshot gets the generic preview. Changing the display mode affects future shares. A previously shared URL keeps its original fields. A recipient who opens a wallet link can load the full onchain recap.

Set `NEXT_PUBLIC_APP_URL` to the public Wrapped origin for previews. Set `NEXT_PUBLIC_PLAUSIBLE_DOMAIN` to the registered domain to enable the six recap events. They use a fixed `/wrapped` analytics URL and omit the referrer. The first share action per recap carries `first=true`. Card views, summary completion, referrals, and empty-story CTA clicks have separate event properties.

Set `WRAPPED_LAUNCHED=1` on the release build to enable indexing for landing and share pages. The launch runbook covers rate limits, the 500-wallet sample, and latency checks. [Launch runbook](./scripts/launch.md)

## Checks and review

Financial tests verify the year boundary, zero/loss/missing returns, entry during the year, pre-year holdings, full exits, self transfers, chain identity and incomplete data. Transport tests check validation, no-history, upstream failure, cross-wallet response rejection and private response headers. Browser review should cover desktop/320px mobile, direct-entry refresh, wallet/ENS, errors/retry, keyboard/swipe, reduced motion and image parity. Run the main backend tests too:

```sh
bun run --cwd apps/yearn test -- src/server/lib/holdings/services/wrapped.test.ts --pool=threads --maxWorkers=4
bun run --cwd packages/wrapped-contract test
bun run tslint
bun run lint:fix
```

Live endpoint verification and deterministic fixture checks are separate evidence. The source sample is never used as current financial truth.

## Deployment

Use an independent app root at `apps/wrapped`. Automatic Git deployment is disabled in the app-local Vercel configuration while the feature is under review; no domain routing or public navigation is changed. Configure hosting duration limits to accommodate the main holdings API; the app caps its upstream request at 180 seconds. A timeout is retryable and never detaches background work. Production rollout must validate provider limits, representative cold/warm generation and rate limits. Noindex is a preview setting and provides no authentication.

Source reference: `jorphex/yHelper/yearn-wrapped` at `11f65daa98658bfa1bf7e0672e045577dd6f0560`. The source checkout is untouched. Private preview URLs belong in review conversations, never GitHub or pull request descriptions.

Use the sun or moon in the Yearn header, or the theme option in the mobile menu, to switch the recap and PNG exports between light and dark. Wrapped follows the device theme until you save a preference.
