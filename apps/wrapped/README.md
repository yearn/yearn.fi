# Yearn Wrapped

A read-only 2026 wallet recap in Next.js, React and TypeScript. Connect a wallet or enter an address/ENS name, navigate a conditional story deck with vertical scroll gestures, right-side progress dots, arrow keys or swipes, and customize a summary card to save or share from any slide.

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

The main app loads root environment configuration. Its existing `ENVIO_GRAPHQL_URL`, optional Envio password, yearn-prices credentials and optional holdings Redis configuration apply unchanged. Wrapped itself needs no Envio/pricing credentials. `YEARN_HOLDINGS_URL` is a server-only base URL for a Yearn deployment containing this branch's `/api/holdings/wrapped` route. The default is `https://yearn.fi`; deploy the main backend change before pointing a separately hosted Wrapped app at production.

Live recaps use the Yearn HTTP API. Frozen bundle replay deliberately imports Yearn's existing server-side accounting source to keep snapshot math aligned without reimplementing it or calling live providers. The two apps share the root TypeScript baseline. If Yearn adds or changes a path alias, update the matching mapping in Wrapped so its Next build and Vitest run resolve the same imports.

Injected wallets work without WalletConnect configuration. For WalletConnect, provide an app-specific project ID and allowed domain. ENS uses the configured Ethereum RPC through Viem. It tries the universal resolver first, then the resolver registered for the exact name when a legacy Ethereum address record is missed. Registry ownership is never substituted for an address record; RPC failures remain distinct from missing records. Connecting only supplies an address; no signature or transaction is requested.

## Analytics

In the `yearn.fi` Plausible dashboard, [filter by hostname](https://plausible.io/docs/subdomain-hostname-filter)
for `wrapped.yearn.fi` to see unique visitors and visits. Check **Time on Page** for active viewing time, including
single-screen visits. Plausible counts those visits as zero seconds in [Visit Duration](https://plausible.io/docs/metrics-definitions).

Wrapped reports three screen paths, `/` for entry, `/recap` for a wallet or bundle recap, and `/shared` for a shared card.
Changing slides or switching wallets within a screen does not add a pageview. The browser sends pageviews and
engagement directly to Plausible. Event bodies omit referrers, query strings, fragments, share IDs and wallet data.
[Plausible uses the request IP address and user agent](https://plausible.io/data-policy) to count daily visitors
without storing either raw value or setting tracking cookies.

Previews are off by default. Set `NEXT_PUBLIC_PLAUSIBLE_DOMAIN` to a registered site identifier before building
to enable a preview or override the production dashboard. Local testing also requires
`NEXT_PUBLIC_PLAUSIBLE_TRACK_LOCALHOST=true`. Intercept `https://plausible.io/api/event` during browser tests.

## Share links

Configure `WRAPPED_RATE_LIMIT_REDIS_URL` and `WRAPPED_RATE_LIMIT_REDIS_TOKEN` with the Upstash REST URL and its
read/write token in the Wrapped deployment or `apps/wrapped/.env.local`. Copy link and the sharing actions create a
`/s/<id>` URL from the selected card. Wrapped resolves the stats from the recap and saves the visible card in Redis
indefinitely. Anyone with the link can view it. Hidden wallet labels are omitted. Existing `?view=card#recap=…`
links also work.

New short links can show a shortened wallet address, an ENS name that resolves on-chain to that wallet, or the
generic Wallet bundle label. Local bundle names stay in the user's browser and are not stored in the card.

New link creation allows 12 requests per minute per Vercel client IP, or a shared budget where that client
identity is unavailable. Set `WRAPPED_SHARE_MAX_CARDS` to size the permanent-card creation quota for the Redis
store (default 100,000 new cards). The quota does not delete existing cards or stop people from sharing images.
The Wrapped recap, holdings, and share POST handlers accept up to 4 KiB of JSON. The share limiter runs before the body is read.

Short links use the generic Wrapped image for social previews. Set `NEXT_PUBLIC_APP_URL` to the public origin
of a custom deployment. Wrapped uses the deployment's Vercel URL by default on Vercel.

## Data and meaning

The main Yearn server adds a small recap adapter around its existing settled holdings context and protocol-return history. It reuses normalized V2/V3 events, staking-family mappings, hidden-vault filtering, Kong PPS, yearn-prices historical prices and the existing event/result caches and request limits. Wrapped does not implement a second indexer, pricing collector or yield engine. Both apps validate the version-2 response with `@yearn/wrapped-contract`.

The headline is a calendar-year **Growth Index percentage return**, as selected for the first version. Rebase the existing index against December 31, 2025; for a wallet with no opening position and no pre-year index, use its first available in-year index and disclose that baseline. Require complete index coverage through the latest settled UTC day; missing data remains unavailable. This is estimated protocol performance, not personal profit or USD earned during 2026. The recap is year-to-date until all of 2026 is settled.

The holdings timeline supplies positive holding spans, longest streak, still-held vaults and chain counts. Home base means most time held, not highest monetary value. Flow counts are indexed events, not unique transactions, and omit direct staking deposit/withdrawal events. Self transfers net at the same timestamp. Raw share amounts remain `bigint` inside the existing engine and are never serialized as unsafe JavaScript numbers.

Governance positions are the distinct products with a positive balance in a recap snapshot. Missing snapshots or
balances do not establish that the wallet held zero products.

The longest-hold slide counts the full uninterrupted positive-share streak that overlaps the recap, even if it opened
before January 1 or closed during the year. Open streaks stop at the recap cutoff. The in-year streak remains separate
for calculations that only use the recap window.

Incomplete metadata/share histories suppress rankings that require complete comparisons. The response carries explicit coverage reasons. Unsupported years, no indexed history, unavailable upstreams and invalid addresses remain separate HTTP outcomes. Wallet responses use private/no-store headers. Upstream coordination for live lookups stays with the main site.

The first version intentionally has no annual USD earnings, withdrawal counterfactual, population/cohort comparison or independent market-price collector. Those require separately defined and validated data. The original prototype's Three.js dependency is not required for this version: the official symbol uses CSS perspective/motion with a static reduced-motion state. Existing Yearn fonts and lockup are retained.

## Snapshot previews

For a deployment that follows published releases, set `WRAPPED_SNAPSHOT_BLOB_URL` to the private `latest.json` URL.
The app reads the UTC cutoff and digest from this pointer and pins each request to the matching `packed-<digest>/`
prefix in the same directory. The publisher updates the pointer after uploading and verifying the entire release.

A pinned preview can set `WRAPPED_SNAPSHOT_END` to its UTC cutoff and `WRAPPED_SNAPSHOT_BLOB_URL` to its private
release prefix. For a packed or unpacked local export, use `WRAPPED_SNAPSHOT_DIR` with `WRAPPED_SNAPSHOT_END`.
A linked Vercel project can authenticate with OIDC. For local Blob development, supply a server-only
`BLOB_READ_WRITE_TOKEN` or use a Vercel development token for a linked store.

The gzip-shards-v1 format keeps a byte index for each shard. The recap API reads one wallet, and the browser
decodes the gzip response with DecompressionStream. The API can also return plain JSON. Each server process reuses the
Blob manifest and shard indexes for one minute per active release.

For a single wallet, the response includes the saved activity markers, vault contributions, governance
and story facts when the snapshot contains them. The standalone app can serve these lookups with
Blob credentials and the snapshot cutoff. When a snapshot is configured, bundles also use that frozen
cutoff. They read the member pages and the matching `bundle-inputs` archive to replay the pooled portfolio
and select the strongest eligible comparisons. The browser receives one response. Together with
the private pages, publish the output of `scripts/pack-bundle-inputs.ts` from the export repository under
`bundle-inputs/`.

If a remote Blob read fails, Wrapped requests live Yearn history for the wallet or the entire bundle. Live results
use the live cutoff and omit snapshot rankings. A wallet missing from a healthy snapshot still returns `404`. If live
history is also unavailable, the API returns `503` so the user can retry.

For full hold duration, single-wallet exports need `longestOverlappingStreakDays` on each vault row. Bundle exports need
`preYearPositionDeltas` for each member, with complete normalized pre-year `[chainId, vaultAddress, timestamp, sharesDelta]`
entries, including vaults exited before the year. An empty array means the member has no pre-year changes. Deltas are
serialized as signed integer strings. Legacy snapshots without enough history instead show a clearly labeled recap-only
streak. The undated lifetime winner is not used to select the slide.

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

Use an independent app root at `apps/wrapped`. Vercel's automatic Git deployment stays disabled in the app-local configuration; GitHub Actions deploys previews for pull requests and production on every push to `main`. Configure hosting duration limits to accommodate the main holdings API; the app caps its upstream request at 180 seconds. A timeout is retryable and never detaches background work. Production rollout must validate provider limits, representative cold/warm generation and rate limits. Noindex is a preview setting and provides no authentication.

Source reference: `jorphex/yHelper/yearn-wrapped` at `11f65daa98658bfa1bf7e0672e045577dd6f0560`. The source checkout is untouched. Private preview URLs belong in review conversations, never GitHub or pull request descriptions.

The header theme toggle uses yearn.fi’s shared theme colors and saved `yearn-theme` preference. It follows the device theme until a preference is saved; PNG exports use the selected palette.

Wrapped's wallet bundle picker reads and saves the same browser storage format as Yearn Portfolio. Browser storage is
origin-specific. When the apps use different origins, use **Import a bundle link** with a share link from Yearn
Portfolio or Wrapped to transfer the bundle. A Wrapped recap can include up to 20 wallets. This limit does not change
what you can save in Yearn Portfolio.
