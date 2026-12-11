# Wrapped portfolio story experiments

> Historical prototype record. The removed `/experiments` gallery and its wallet URLs are not served by this PR. For current routes and behavior, see [the Wrapped README](../apps/wrapped/README.md).

The first recap gave one screen each to vault count, network count, busiest hour and first activity. These facts offered little interpretation in isolation. The prototype gallery grouped evidence around questions a wallet owner can answer, with seven alternatives to a longer sequence of slides.

## Implemented alternatives

| Experiment | User question | Visual and interaction | What makes it substantive |
| --- | --- | --- | --- |
| Portfolio brief | What actually stands out? | Four metrics, return path, holding-duration ranks and a computed paragraph | Compares breadth, duration, retention and activity together |
| Vault relationships | Which positions did I keep, exit or revisit? | Sort by holding time; filter holding/exited; expandable vault identities | Shows every vault, longest stretch, time held and continuity rather than just a winner |
| Network footprint | Where did I spend time? | Proportional network panels and per-vault decomposition | Explains the footprint through its constituent holdings |
| Return journey | Was progress steady? What were the setbacks? | Full index path, maximum daily drawdown, selectable monthly return tiles | Reveals path dependence and monthly variability, including negative months |
| Decisions | When did activity bunch up? | Selectable monthly calendar and category ledger | Puts quiet months alongside bursts without scoring either as better |
| Continuity | Which holdings were uninterrupted? | Duration versus longest-stretch scatter, identities, ranked bars | Separates one continuous hold from time split across multiple stretches |
| Three chapters | Can the story be shorter and richer? | An editorial scroll page combining holdings, return and activity | Tests three substantial chapters instead of eleven thin slides |

All seven used the same source payload. Five fictional scenarios exercised dense holdings, quiet activity, negative performance, incomplete history and the original simple demo. The prototype could also load a real wallet without substituting a fixture for a failed request.

## Definitions and limitations

- Vault-days sum positive-share durations for complete vault histories. Overlapping positions count separately. They measure time, never dollar allocation, asset exposure or risk.
- Average simultaneous vaults is total vault-days divided by elapsed calendar days; unavailable if any vault history is incomplete.
- Retention counts complete histories with shares at the cutoff. Exited does not mean sold for profit or loss. Incomplete histories stay uncertain.
- Continuity is longest uninterrupted stretch divided by total time held for the same vault. It does not establish intent or conviction. The scatter view explicitly explains this limit.
- Growth Index is existing Yearn protocol performance, not cash profit, money-weighted return or USD earned. Monthly changes compound and should not be added.
- Drawdown is the greatest observed daily index decline from a prior peak, including opening baseline 100. It excludes intraday movements and is unavailable for incomplete or discontinuous index history.
- Monthly activity counts indexed events, not unique transactions. Staking events can appear in the monthly stream while direct staking deposits and withdrawals are excluded from category totals. The UI explains why these totals may differ.
- Partial final months are labeled. Unavailable return values are not rendered as zero. Missing vault histories are excluded from time shares and explicitly counted.
- Data generation time, annual bounds, coverage warnings, formulas and inspectable raw payload are available in every experiment.

## Twelve further directions

1. Dollar allocation over time: daily stacked area. Requires per-vault settled valuations.
2. Opening value → flows → annual earnings → closing value: accounting bridge. Requires reconciled boundaries and transfer treatment.
3. Vault contribution waterfall: requires a validated attribution methodology.
4. Largest moves: valued event timeline with grouped transactions and receipts.
5. Opening versus closing portfolio: paired allocation snapshots with matching scopes.
6. Look-through underlying exposure: historical strategy/asset composition, not current labels.
7. Cost of moving: transaction gas costs with historical native prices.
8. Holding-the-asset benchmark: explicit weights and rebalance rules.
9. Migration diagram: verified linked flows; temporal proximity is insufficient evidence.
10. Yield versus underlying-price effect: explicit annual accounting and benchmark currency.
11. Portfolio value milestones: settled USD total history, distinguishing price effects from inflows.
12. Personal year-end letter: evidence-linked narrative built from verified facts, not an inferred investor personality.

## Product recommendation to evaluate

Start with the portfolio brief, return journey and vault relationships as the strongest working candidates. Use the three-chapter view to compare information density against the current slideshow. The network footprint and continuity chart are useful supporting views but cannot substitute for financial allocation.

The next major improvement is dollar-weighted portfolio history using the existing holdings engine. Before implementing it, agree on valuation scope, boundary dates, unsupported assets and transfer accounting. Annual USD earnings and per-vault attribution remain separate accounting decisions; the existing lifetime totals must not be relabeled.

## Review questions

- Can a user name their longest verified holding and distinguish it from their largest dollar position?
- Can they identify a negative month and understand that the final percentage hides the path?
- Can they tell a quiet month from missing history?
- Does the brief answer more questions in one view than four original slides?
- Does a three-chapter narrative feel more worthwhile than repeated one-stat screens?
- Which two views deserve to survive, and which require dollar values to be useful?

## Validation scope

Focused calculation tests cover overlapping durations, monthly compounding, gaps, incomplete histories, quiet holders, losses, empty portfolios and contract-valid fixtures. Browser checks cover every experiment and scenario, filtering, month selection, source inspection, responsive layouts, themes and the existing live wallet endpoint. Exact results are reported with delivery; this document is a design and implementation record, not a claim of automated checks by itself.
