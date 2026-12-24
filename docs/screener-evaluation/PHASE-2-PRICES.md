# Phase 2: price collector and first early report

Written on 24 December 2026, before any result was calculated. Development and private research only.

## Boundaries

- Nothing here is used by the live app. No database is read or written; the finds come from one private file.
- Prices are licensed for individual use. They are kept in a private folder outside every git checkout (the code refuses anything else) and are never committed.
- The Polygon key is read from a file only its owner can open, sent in a header, and removed from every message.
- Free plan only: at most five requests a minute. If the plan refuses something, the work stops and says so.
- The evaluation method, U and its limits are unchanged (`app/core/evaluation`, draft 5). The method stays a draft, so nothing can be called Good.

## What is collected

| What | Range |
|---|---|
| The whole market, every day: price and volume | 15 Sep 2025 to 23 Dec 2026 |
| Dated stock list for the session before every find, disappeared companies included | 23 Oct to 22 Dec 2026 |
| Splits | same range |
| Sector code and shares outstanding, as known on the first list day the stock matters | every possible control |
| One-minute price and volume, premarket and after hours included | every find and every control: 273 sessions before its first find to 20 after its last |
| Past earnings with their filing dates (SEC) | Growth Pullback finds and controls |

Everything is stored as traded; splits are applied when reading.

## Fixed choices

These fill in what the method leaves open. They may not change after results are seen.

1. **Finds:** one account, first sighting, 26 October to 23 December 2026. The rule version was not recorded, so every find counts as "unknown rules".
2. **Entry price:** the first real trade in the entry minute or the four after it. The real minute is kept. The report counts "in the very minute" and "1 to 4 minutes late" apart. Nothing within five minutes means missing. Past days follow the same rule.
3. **Price, dollars traded, volatility:** close on the list day; average over 20 sessions; standard deviation of daily returns over 20 sessions. At least 15 traded days, or unknown.
4. **Sector:** first two digits of the official SIC code. Unknown is never guessed, so funds and preferred shares have no controls.
5. **Company size:** shares known on that date × price.
6. **After the entry day** the reference trade uses daily bars, as the engine describes; a day that touches both levels counts as the stop.
7. **Costs:** the tool's own estimate by price and dollars traded (`app/core/costs.mjs`), both ways. It is an estimate, not a quote.
8. **Holds that cannot have ended by 23 December** are left out by date alone. A stock that stopped trading during its hold counts as missing.
9. **No early look:** the report step refuses to run until everything planned is collected.

## Known before the first result

- The rules need 10 separate periods. By 23 December there are 21 for a 1-day hold, 7 for 5 days, 4 for 10 and 2 for 20. **So the main 5-day question must read "not enough evidence yet", whatever the numbers look like.**
- Trend Leaders has 59 finds; 100 are needed.
- Shorts are price-only: borrowing is not known.
- All finds come from one two-month market. A promising number is a reason to keep watching, not proof.
- A stock that changed its ticker has a shorter history here and may have no U.
- The screeners' own facts (volume, averages, month high) are recalculated from Polygon prices and can differ a little from TradingView's.
- Some finds are over-the-counter stocks, which are not in the exchange list. They have no controls and count as missing; they are not quietly removed.

## Protections added after review, still before any result

- **Disappeared companies** stay in every dated list they were on, as finds and as possible controls. If one stops trading during a hold, that hold is counted as `stopped-trading`, for finds and controls apart. It has no result, so the report must say that these holds could hide large losses or takeovers.
- **Splits** take effect on their own date. The entry, stop and target are the prices seen on the entry day; a later split converts only the later bars. Premarket volume is in the shares of that day. Matching uses the price as traded on the list day.
- **Exact and late prices** are counted apart for finds and controls. The finds and controls that traded in the very entry minute are also shown on their own, as a description and not as another question.
- **Missing** is told per screener and by reason (`not-on-an-exchange`, `no-price-within-5-minutes`, `not-traded-that-day`, `no-price-after-entry`, `stopped-trading`). It never becomes a trade, a loss or a zero. A result speaks only for the finds that have prices, not for the over-the-counter ones.

## The labels of the report, fixed before any result

| Label | When |
|---|---|
| Not testable with current coverage | more than 10% of the finds have no result |
| Insufficient data | the engine says `insufficient` |
| No demonstrated advantage | the engine says `none` or `unfavorable` |
| Promising | the engine says `preliminary`; it is not proof |

Beside each label: win rate, average return after costs, expectancy in R, worst trade and drawdown, for finds and controls; confidence range, sample size, missing prices by reason.
