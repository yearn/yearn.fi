# Single-screen performance mockups

> Historical prototype record. The removed `/experiments` gallery and the mockup view IDs below are not supported routes or query values in this PR. For the current app, see [the Wrapped README](../apps/wrapped/README.md).

The prototype gallery presented 21 screens: the original seven directions, twelve additional directions, and two individual-vault performance screens. That deck replaced multi-panel scrolling versions and used previous/next controls, a view selector, arrow keys, and mockup IDs to navigate.

## All twelve additional directions are implemented

| View ID | Mockup | Visual / interaction |
| --- | --- | --- |
| allocation | Dollar allocation over time | Four-layer schematic USD area chart, closing value and allocation changes |
| bridge | Money in, out and earned | Signed opening/flow/result/closing bridge with a reconciled equation |
| attribution | What drove the result | Per-vault dollar contribution bars with distinction from return rankings |
| moves | Largest moves | Ranked, priced transactions with their effect on exposure |
| boundaries | Opening and closing allocations | Paired weight bars, including a genuine zero opening WBTC position |
| underlying | Look-through exposure | Stablecoin/volatile asset split and four constituent weights |
| cost | Transaction costs | Chain breakdown, transaction count and gas relative to the investment result |
| benchmark | Portfolio versus matched assets | Paired performance paths, return difference and drawdown comparison |
| migrations | Capital migrations | Linked source/destination vaults with external cash-flow impact |
| drivers | Yield versus asset prices | Additive dollar decomposition; stablecoin and volatile-asset tabs |
| milestones | Value milestones | Schematic balance path and crossings annotated with capital additions |
| letter | Year-end letter | Compact narrative connecting flows, investment results, vault contribution and drawdown |

## More individual-vault performance

- **vault-detail:** Select USDC, WETH, USDS or WBTC. See holding-period return versus the underlying benchmark, dollar earnings, drawdown, closing value and the reconciled value equation.
- **vault-compare:** Switch among return, dollar contribution and drawdown. Sorting and the headline update together. Different winners answer different questions; different holding periods are disclosed.
- The original **vaults** screen now places each vault's dollar result next to its holding-period return when viewing fictional financial data.
- The original **brief** distinguishes $33k balance growth from $25k net inflows and $8k investment result. **return** includes the path, drawdown and compounding monthly returns.

## Fixture integrity

The financial fixture is fictional, never written into the Wrapped API, and visibly labeled on every screen. Its opening value is $100k, deposits $40k, withdrawals $15k, investment result $8k and closing value $133k. All four individual vault equations reconcile to the totals. Yield components sum to $5,300 and underlying price effects to $2,700. External gas costs of $184 are shown separately and are not deducted twice. Monthly return values compound to the illustrative +7.8% Growth Index result; the schematic index has the declared 5.4% maximum drawdown.

Allocation and balance milestone paths are labeled schematic: their intermediate points are visual proposals, not a derived daily ledger. Return paths and per-vault returns also remain illustrative, not validated accounting output. A negative WBTC yield component is retained to exercise a loss hidden by positive underlying-price performance.

## Source separation

A real address can still load the original seven directions from the existing holdings endpoint. Existing data is presented as holding durations and Growth Index performance, without inferring personal earnings. The twelve new financial directions and two vault-performance additions always use fictional values until the backend accounting is implemented. With a live wallet selected, these screens explicitly say **NOT THIS WALLET**. Failed live requests show an error and retry control rather than substituting mock data.

## Screen constraint

The gallery uses the viewport as its frame. Every screen contains its own result, supporting visual, interpretation and data-boundary note; the navigation stays outside the content frame. Longer lists use explicit pages or tabs. The intent is no document scrolling and no concealed overflow, including on short portrait phones. Light and dark themes reuse yearn.fi tokens. The validation checks content bounds and minimum chart size, rather than merely setting `overflow: hidden`.

## Review verification

All 21 mockups were checked at 1440×900, 1280×720, 390×844 and 320×568: 84 layouts with no document scroll, horizontal overflow, out-of-frame content or charts below the minimum inspection height. The original seven live-data screens were also checked at the short phone size. Interactive checks cover vault selection, comparison sorting, theme persistence and explicit live/fictional separation. Focused tests verify cash-flow reconciliation, yield/price decomposition, monthly compounding, drawdown paths and the single-deposit vault return.

## Galloway live-data integration

The wallet source now remains live across all 21 screens; entering a financial screen no longer silently switches to fictional values. The adapter at `/api/performance` calls the existing Yearn endpoints for protocol-return family history, covered balance history and three dated breakdowns. ENS was freshly verified against Ethereum as `0x5b0D3243c78fB9d4AC035fB2384FFdf7A9eF6396`.

- Opening snapshot: Dec 31, 2025. Midyear: Jun 30, 2026. Closing: the recap's settled cutoff. Missing or incomplete snapshots never become zero allocations.
- Portfolio balance points are displayed only with complete source coverage; gaps remain gaps.
- Vault returns use the Dec 31 family index if exposed then, otherwise the first observed in-year family index. They end at the last held observation on/before cutoff, which preserves exited positions. They are protocol share-price performance over the indicated interval, not personal USD P&L or annualized APY.
- Family contribution is the change in the existing cumulative index contribution over the annual window, divided by the portfolio Dec 31 index and expressed in percentage points. It is not a dollar earnings estimate.
- The compact source returns 11 of Galloway's 13 families. Rankings explicitly cover returned families only. All 13 vaults remain selectable in the scorecard, with missing histories shown as unavailable.
- Snapshot and balance changes are not relabeled as profits. Annual flow reconciliation, yield/price decomposition, look-through exposure, gas, matched-asset benchmarks and receipt-verified migration data remain unavailable. Those screens explain their missing source while showing verified portfolio context.
- No new data provider, account-address database or lifetime-to-annual relabeling is introduced. The API is wallet-scoped and `private, no-store`.

## Consolidated portfolio chart and depositor returns

Return Journey has been merged into the portfolio brief; the screen selector now has 20 entries. The actual timeline uses the same blue line and 50%-to-transparent area gradient treatment as yearn.fi performance charts, with a shadow around the chart frame. Endpoint and date labels retain their original formatting. The portfolio chart aligns its header, plot and dates to one shared gutter, with equal top and bottom padding.

The first chart supports hover, tap and keyboard inspection. Month-to-date return is the hovered index divided by the previous calendar month-end index minus one; the first exposed month uses the validated baseline instead. Cumulative return uses the normalized annual baseline of 100. Missing observations or calendar-day gaps produce unavailable metrics, not invented zero gains. The tooltip never uses observations after the selected date.

Vault marquee cards show the individual depositor's observed held-interval protocol return from the existing family-performance series, keyed by chain and vault address. They do not show current advertised vault APY or imply USD P&L. All 13 cards remain present, including two explicitly unavailable returns in Galloway's compact source response.
